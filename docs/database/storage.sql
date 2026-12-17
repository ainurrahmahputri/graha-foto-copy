-- =====================================================================
-- Bucket Storage untuk berkas pesanan dan foto bukti bayar (khusus Supabase).
-- Jalankan di SQL Editor SETELAH schema.sql.
-- Bucket privat: tidak bisa dibuka lewat URL publik. Frontend hanya bisa
-- mengunggah lewat signed upload URL yang dibuat backend (Tahap 6).
-- Database lama yang belum punya bucket bukti-bayar cukup menjalankan
-- migrasi/003_bukti_bayar.sql, atau menjalankan ulang file ini (aman).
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

-- Foto bukti pembayaran (JPEG, maks. 5 MB), diunggah pelanggan dan dilihat admin.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bukti-bayar', 'bukti-bayar', false, 5242880, array['image/jpeg'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
