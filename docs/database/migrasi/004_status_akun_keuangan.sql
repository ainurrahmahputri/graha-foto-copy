-- Migrasi 004: tahap pesanan, akun pelanggan, pengeluaran. Aman dijalankan ulang.
alter table public.orders add column if not exists tahap text
  check (tahap is null or tahap in ('dikonfirmasi', 'dicetak', 'siap', 'ditolak'));

create table if not exists public.pengeluaran (
  id          uuid primary key default gen_random_uuid(),
  tanggal     date not null,
  keterangan  text not null,
  jumlah      integer not null check (jumlah > 0),
  created_at  timestamptz not null default now()
);

create table if not exists public.akun_pelanggan (
  no_wa         text primary key,
  pin_hash      text not null,
  client_id     uuid not null unique,
  gagal         smallint not null default 0,
  kunci_sampai  timestamptz,
  created_at    timestamptz not null default now()
);

alter table public.pengeluaran enable row level security;
alter table public.akun_pelanggan enable row level security;
revoke all on public.pengeluaran, public.akun_pelanggan from anon, authenticated;
grant select, insert, update, delete on public.pengeluaran, public.akun_pelanggan to service_role;

notify pgrst, 'reload schema';
