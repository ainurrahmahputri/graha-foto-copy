-- Migrasi 007: pilihan mode warna pelanggan (auto = ikuti analisis AI, bw = semua halaman dihitung hitam putih).
-- Aman dijalankan ulang. Pesanan lama otomatis berisi 'auto', jadi perilakunya tidak berubah.
alter table public.orders add column if not exists mode_warna text not null default 'auto'
  check (mode_warna in ('auto', 'bw'));
