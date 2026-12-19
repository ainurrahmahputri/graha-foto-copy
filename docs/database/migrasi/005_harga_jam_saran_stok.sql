-- Migrasi 005: jilid, sisi, jam ambil, saran AI, tabel harga toko, tabel stok. Aman dijalankan ulang.
alter table public.orders add column if not exists jilid text not null default 'none'
  check (jilid in ('none', 'staples', 'spiral'));
alter table public.orders add column if not exists sisi text not null default '1'
  check (sisi in ('1', '2'));
alter table public.orders add column if not exists ambil_at timestamptz;
alter table public.order_files add column if not exists saran text;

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

alter table public.harga_toko enable row level security;
alter table public.stok enable row level security;
revoke all on public.harga_toko, public.stok from anon, authenticated;
grant select, insert, update on public.harga_toko, public.stok to service_role;

notify pgrst, 'reload schema';
