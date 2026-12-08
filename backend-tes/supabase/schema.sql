-- Skema database Graha Foto Copy.
-- Cara pakai: Supabase > SQL Editor > New query > tempel seluruh isi file ini > Run.
-- Aman dijalankan ulang (memakai "if not exists").

-- 1 baris konfigurasi toko
create table if not exists shop_config (
  id         int primary key default 1 check (id = 1),
  shop       jsonb not null default '{}'::jsonb,
  photo_path text,
  qris_path  text
);
insert into shop_config (id) values (1) on conflict (id) do nothing;

-- pesanan
create table if not exists orders (
  code         text primary key,
  client_id    text not null,
  name         text not null,
  wa           text not null default '',
  color        text not null check (color in ('bw', 'color')),
  size         text not null check (size in ('A4', 'F4', 'A3')),
  sides        text not null check (sides in ('1', '2')),
  copies       int  not null check (copies between 1 and 999),
  bind         text not null check (bind in ('none', 'staples', 'spiral')),
  pickup       text not null check (pickup in ('today', 'tomorrow')),
  pickup_label text not null default '',
  note         text not null default '',
  pages        int  not null default 0,
  total        int,
  status       text not null default 'menghitung'
               check (status in ('menghitung', 'draft', 'menunggu', 'dikonfirmasi', 'dicetak', 'siap', 'selesai', 'ditolak')),
  pay_method   text check (pay_method in ('qris', 'ewallet', 'bank')),
  has_proof    boolean not null default false,
  proof_path   text,
  ai           jsonb,
  admin_note   text not null default '',
  created_at   bigint not null,
  paid_at      bigint,
  status_at    jsonb not null default '{}'::jsonb
);
create index if not exists orders_client_idx  on orders (client_id, created_at desc);
create index if not exists orders_created_idx on orders (created_at desc);

-- berkas milik pesanan
create table if not exists order_files (
  order_code text not null references orders (code) on delete cascade,
  idx        int  not null,
  name       text not null,
  type       text not null,
  size       int  not null default 0,
  pages      int  not null default 1,
  path       text not null,
  primary key (order_code, idx)
);

-- pengeluaran (untuk laba bersih di dashboard)
create table if not exists expenses (
  id         uuid primary key default gen_random_uuid(),
  d          date not null,
  n          text not null,
  amt        bigint not null check (amt >= 0),
  created_at timestamptz not null default now()
);

-- stok barang
create table if not exists inventory_items (
  id  bigserial primary key,
  pos int  not null default 0,
  n   text not null,
  q   int  not null default 0,
  min int  not null default 0
);

-- Keamanan: nyalakan RLS tanpa policy. Kunci "anon" tidak bisa membaca apa pun.
-- Hanya backend (kunci service_role) yang bisa mengakses tabel ini.
alter table shop_config      enable row level security;
alter table orders           enable row level security;
alter table order_files      enable row level security;
alter table expenses         enable row level security;
alter table inventory_items  enable row level security;

-- Bucket penyimpanan file. Berkas dan bukti bayar PRIVAT. Foto toko dan QRIS publik.
insert into storage.buckets (id, name, public) values
  ('order-files',  'order-files',  false),
  ('order-proofs', 'order-proofs', false),
  ('shop-assets',  'shop-assets',  true)
on conflict (id) do nothing;
