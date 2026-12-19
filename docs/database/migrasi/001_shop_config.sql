-- =====================================================================
-- Migrasi 001: tabel konfigurasi toko (nama, alamat, WA, jam buka, mode buka/tutup).
-- Jalankan SEKALI di SQL Editor untuk database yang sudah dibuat dengan schema.sql
-- sebelum 15 Des 2026. Database baru cukup menjalankan schema.sql (sudah termasuk).
-- Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.shop_config (
  id          smallint primary key default 1 check (id = 1),   -- hanya satu baris
  data        jsonb not null,                                   -- divalidasi backend
  updated_at  timestamptz not null default now()
);

alter table public.shop_config enable row level security;
revoke all on public.shop_config from anon, authenticated;
grant select, insert, update on public.shop_config to service_role;

comment on table public.shop_config is 'Konfigurasi toko (satu baris). Diakses hanya oleh backend.';
