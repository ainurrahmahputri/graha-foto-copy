-- =====================================================================
-- Migrasi 002: keyakinan model (confidence) per halaman.
-- Jalankan SEKALI di SQL Editor untuk database yang dibuat sebelum 16 Des 2026.
-- Database baru cukup menjalankan schema.sql (sudah termasuk). Aman dijalankan ulang.
-- =====================================================================

alter table public.order_pages
  add column if not exists confidence numeric(5, 4)
  check (confidence is null or confidence between 0 and 1);

comment on column public.order_pages.confidence is 'Keyakinan model terhadap kelas tarif (0-1); null untuk analisis tiruan. Rendah = perlu dicek admin.';

-- Mempercepat pencarian pesanan per status analisis (pemulihan & pembersihan berkala).
create index if not exists orders_status_analisis_idx on public.orders (status_analisis, updated_at);
