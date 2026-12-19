-- =====================================================================
-- Skema database Graha Media Percetakan (Supabase / PostgreSQL)
-- Jalankan di Supabase: Dashboard > SQL Editor > tempel seluruh isi file ini > Run.
-- Aman dijalankan ulang pada database kosong. Untuk mengubah skema yang sudah
-- berisi data, buat file migrasi baru, jangan menjalankan ulang file ini.
-- Isi file ini sudah mencakup migrasi 001-007. Database BARU cukup menjalankan
-- file ini (lalu storage.sql); migrasi hanya untuk database yang dibuat lebih dulu.
--
-- Prinsip:
-- - Frontend TIDAK mengakses tabel ini secara langsung. Semua akses lewat
--   backend Express memakai service role key (keputusan mentor, 5 Des 2026).
-- - Row Level Security (RLS) dinyalakan tanpa policy, sehingga anon key dan
--   pengguna login tidak bisa membaca atau mengubah apa pun. Service role
--   melewati RLS.
-- - Tarif TIDAK disimpan di database: sumbernya backend/src/config/tarif.json
--   (tercatat di Git). Setiap pesanan menyimpan versi tarif yang dipakai.
-- =====================================================================

create extension if not exists pgcrypto;  -- gen_random_uuid()

-- ---------- tipe status ----------
do $$ begin
  create type public.status_pesanan as enum ('belum_selesai', 'selesai');
exception when duplicate_object then null; end $$;

do $$ begin
  -- menunggu_upload -> dihitung -> siap / gagal
  create type public.status_analisis as enum ('menunggu_upload', 'dihitung', 'siap', 'gagal');
exception when duplicate_object then null; end $$;

-- ---------- pesanan ----------
create table if not exists public.orders (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique
                   check (code ~ '^GM-[0-9]{6}-[A-Z0-9]{4}$'),           -- mis. GM-261215-K7QX
  client_id        uuid not null,                                          -- ID klien (UUID) dari browser pelanggan
  user_id          uuid,                                                   -- diisi bila pelanggan login (opsional, Tahap 8)

  nama_pelanggan   text not null check (char_length(btrim(nama_pelanggan)) between 1 and 100),
  no_wa            text not null check (no_wa ~ '^\+?[0-9]{8,15}$'),
  jenis_kertas     text not null check (char_length(jenis_kertas) between 1 and 50), -- divalidasi backend terhadap tarif.json
  rangkap          integer not null default 1 check (rangkap between 1 and 100),
  laminating       boolean not null default false,
  catatan          text check (catatan is null or char_length(catatan) <= 500),
  jilid            text not null default 'none' check (jilid in ('none', 'staples', 'spiral')),
  sisi             text not null default '1' check (sisi in ('1', '2')),    -- 1 = satu sisi, 2 = bolak-balik (belum memengaruhi harga)
  mode_warna       text not null default 'auto' check (mode_warna in ('auto', 'bw')), -- auto = ikuti analisis AI, bw = semua hitam putih (migrasi 007)
  ambil_at         timestamptz,                                            -- jam ambil pilihan pelanggan (migrasi 005)

  status_analisis  public.status_analisis not null default 'menunggu_upload',
  pesan_analisis   text,                                                   -- alasan bila status_analisis = 'gagal'

  harga_estimasi   integer check (harga_estimasi is null or harga_estimasi >= 0),  -- rupiah, setelah pembulatan
  harga_mentah     numeric(14, 2) check (harga_mentah is null or harga_mentah >= 0),
  rincian_harga    jsonb,                                                  -- { cetakBw, cetakWarna, laminating }
  versi_tarif      text,
  tarif_simulasi   boolean not null default false,
  harga_final      integer check (harga_final is null or harga_final >= 0), -- opsional: dikonfirmasi admin (menunggu keputusan tim)

  metode_bayar     text check (metode_bayar is null or metode_bayar in ('qris', 'ewallet', 'bank')),  -- migrasi 003
  bukti_at         timestamptz,                                            -- kapan foto bukti bayar dikirim
  tahap            text check (tahap is null or tahap in ('dikonfirmasi', 'dicetak', 'siap', 'ditolak')),  -- migrasi 004

  status           public.status_pesanan not null default 'belum_selesai',
  catatan_admin    text check (catatan_admin is null or char_length(catatan_admin) <= 500),

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  selesai_at       timestamptz,

  -- harga hanya boleh terisi setelah analisis selesai
  constraint harga_setelah_analisis check (harga_estimasi is null or status_analisis = 'siap'),
  -- waktu selesai konsisten dengan status
  constraint selesai_konsisten check ((status = 'selesai') = (selesai_at is not null))
);

create index if not exists orders_client_idx  on public.orders (client_id, created_at desc);
create index if not exists orders_user_idx    on public.orders (user_id, created_at desc) where user_id is not null;
create index if not exists orders_status_idx  on public.orders (status, created_at desc);
create index if not exists orders_status_analisis_idx on public.orders (status_analisis, updated_at);

-- ---------- berkas per pesanan ----------
create table if not exists public.order_files (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders (id) on delete cascade,
  idx              smallint not null check (idx between 0 and 19),         -- urutan berkas dalam pesanan
  nama_asli        text not null check (char_length(nama_asli) between 1 and 255),
  storage_path     text not null unique,                                   -- nama di bucket, ditentukan server
  ukuran_bytes     integer not null check (ukuran_bytes > 0),
  jumlah_halaman   integer check (jumlah_halaman is null or jumlah_halaman > 0),
  upload_selesai   boolean not null default false,
  saran            text,                                                   -- saran kualitas dari AI (migrasi 005)
  created_at       timestamptz not null default now(),
  unique (order_id, idx)
);

create index if not exists order_files_order_idx on public.order_files (order_id);

-- ---------- hasil analisis warna per halaman ----------
create table if not exists public.order_pages (
  id               bigint generated always as identity primary key,
  file_id          uuid not null references public.order_files (id) on delete cascade,
  no_halaman       integer not null check (no_halaman >= 1),
  persen_warna     numeric(5, 2) not null check (persen_warna between 0 and 100),
  kelas_warna      smallint not null check (kelas_warna in (0, 10, 30, 70, 100)), -- 0 = hitam putih
  confidence       numeric(5, 4) check (confidence is null or confidence between 0 and 1), -- keyakinan model
  unique (file_id, no_halaman)
);

-- ---------- updated_at otomatis ----------
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- ---------- keamanan ----------
alter table public.orders      enable row level security;
alter table public.order_files enable row level security;
alter table public.order_pages enable row level security;
-- Sengaja tanpa policy: hanya service role (backend) yang bisa mengakses.

-- Hak akses eksplisit (dibutuhkan bila "Grant API access to new tables automatically"
-- tidak dicentang saat membuat project). Hanya service_role (backend) yang diberi akses.
revoke all on public.orders, public.order_files, public.order_pages from anon, authenticated;
grant select, insert, update, delete on public.orders, public.order_files, public.order_pages to service_role;
grant usage, select on sequence public.order_pages_id_seq to service_role;

comment on table public.orders      is 'Pesanan cetak. Diakses hanya oleh backend Express (service role).';
comment on table public.order_files is 'Berkas PDF per pesanan; file asli ada di Storage bucket order-files.';
comment on table public.order_pages is 'Hasil analisis warna per halaman, agar admin bisa melihat halaman yang berwarna.';

-- ---------- konfigurasi toko (sama dengan migrasi/001_shop_config.sql) ----------
create table if not exists public.shop_config (
  id          smallint primary key default 1 check (id = 1),   -- hanya satu baris
  data        jsonb not null,                                   -- divalidasi backend
  updated_at  timestamptz not null default now()
);

alter table public.shop_config enable row level security;
revoke all on public.shop_config from anon, authenticated;
grant select, insert, update on public.shop_config to service_role;

comment on table public.shop_config is 'Konfigurasi toko (satu baris). Diakses hanya oleh backend.';

-- ---------- akun pelanggan, pengeluaran, harga toko, stok (sama dengan migrasi 004 dan 005) ----------
-- Akun hanya menyimpan client_id milik pelanggan, supaya riwayat pesanan bisa dibuka dari perangkat lain.
create table if not exists public.akun_pelanggan (
  no_wa         text primary key,
  pin_hash      text not null,                                             -- scrypt, PIN tidak pernah disimpan polos
  client_id     uuid not null unique,
  gagal         smallint not null default 0,                               -- salah PIN berturut-turut
  kunci_sampai  timestamptz,                                               -- terkunci sementara setelah 5 kali salah
  created_at    timestamptz not null default now()
);

create table if not exists public.pengeluaran (
  id          uuid primary key default gen_random_uuid(),
  tanggal     date not null,
  keterangan  text not null,
  jumlah      integer not null check (jumlah > 0),                         -- rupiah
  created_at  timestamptz not null default now()
);

-- Harga yang diubah admin menimpa tarif.json; satu baris berisi JSON yang divalidasi backend.
create table if not exists public.harga_toko (
  id          smallint primary key default 1 check (id = 1),
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.stok (
  id          smallint primary key default 1 check (id = 1),
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- Riwayat chatbot FAQ per perangkat (X-Client-Id). Hanya teks percakapan: tanpa isi dokumen, kunci, atau data pembayaran.
create table if not exists public.chat_messages (
  id          bigint generated always as identity primary key,
  client_id   uuid not null,
  peran       text not null check (peran in ('user', 'bot')),
  isi         text not null check (char_length(isi) between 1 and 2000),
  intent      text,
  sumber      jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_client_idx on public.chat_messages (client_id, id);

alter table public.akun_pelanggan enable row level security;
alter table public.pengeluaran    enable row level security;
alter table public.harga_toko     enable row level security;
alter table public.stok           enable row level security;
alter table public.chat_messages  enable row level security;
revoke all on public.akun_pelanggan, public.pengeluaran, public.harga_toko, public.stok, public.chat_messages from anon, authenticated;
grant select, insert, update, delete on public.akun_pelanggan, public.pengeluaran to service_role;
grant select, insert, update on public.harga_toko, public.stok to service_role;
grant select, insert, delete on public.chat_messages to service_role;

notify pgrst, 'reload schema';
