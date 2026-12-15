-- =====================================================================
-- Bucket Storage untuk berkas pesanan (khusus Supabase).
-- Jalankan di SQL Editor SETELAH schema.sql.
-- Bucket privat: tidak bisa dibuka lewat URL publik. Frontend hanya bisa
-- mengunggah lewat signed upload URL yang dibuat backend (Tahap 6).
--
-- file_size_limit 10 MB adalah nilai awal. Sesuaikan dengan batas yang
-- disepakati tim (kapasitas Supabase gratis terbatas, risiko R9).
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-files', 'order-files', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
