-- Migrasi 003: bukti bayar. Jalankan sekali di SQL Editor. Aman dijalankan ulang.
alter table public.orders add column if not exists metode_bayar text
  check (metode_bayar is null or metode_bayar in ('qris', 'ewallet', 'bank'));
alter table public.orders add column if not exists bukti_at timestamptz;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bukti-bayar', 'bukti-bayar', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
