# Database (Supabase)

| File | Isi |
|---|---|
| `schema.sql` | Tabel `orders`, `order_files`, `order_pages`, tipe status, trigger `updated_at`, dan Row Level Security |
| `storage.sql` | Bucket privat `order-files` untuk berkas PDF (maks. 10 MB, hanya `application/pdf`) |
| `migrasi/002_confidence_halaman.sql` | Kolom keyakinan model per halaman + indeks status analisis. **Jalankan sekali** bila database dibuat sebelum 16 Des 2026 |
| `migrasi/001_shop_config.sql` | Tabel konfigurasi toko. **Jalankan sekali** bila database dibuat sebelum 15 Des 2026 (sudah termasuk di `schema.sql` untuk database baru) |

## Struktur tabel

```
orders (1) ──< order_files (banyak) ──< order_pages (banyak)
```

- **orders**: satu pesanan. Opsi cetak, status analisis (`menunggu_upload` → `dihitung` → `siap` / `gagal`), estimasi harga beserta rinciannya dan versi tarif yang dipakai, status pesanan (`belum_selesai` / `selesai`).
- **order_files**: berkas PDF dalam pesanan. File aslinya ada di Storage; tabel ini menyimpan nama asli, path di bucket (ditentukan server), ukuran, jumlah halaman, dan tanda upload selesai.
- **shop_config**: satu baris berisi info toko (nama, alamat, WA, jam buka/tutup, mode), diubah admin lewat `PUT /api/config`.
- **order_pages**: hasil analisis warna per halaman (persentase dan kelas 0/10/30/70/100), supaya admin bisa melihat halaman mana yang berwarna.

Tarif tidak disimpan di database. Sumbernya `backend/src/config/tarif.json` (tercatat di Git), dan setiap pesanan menyimpan `versi_tarif` yang dipakai saat dihitung.

## Aturan yang dijaga database

- Format kode pesanan `GM-YYMMDD-XXXX`, nomor WA 8–15 digit, rangkap 1–100, catatan maks. 500 karakter.
- Harga hanya boleh terisi setelah `status_analisis = 'siap'`.
- `status = 'selesai'` wajib disertai `selesai_at`, dan sebaliknya.
- Persentase warna 0–100, kelas warna hanya 0/10/30/70/100, satu baris per halaman.
- Menghapus pesanan otomatis menghapus berkas dan hasil analisisnya.
- **RLS menyala tanpa policy**: anon key dan pengguna login tidak bisa membaca/menulis apa pun. Hanya backend (service role key) yang bisa mengakses.

## Cara setup

1. Buat project di [supabase.com](https://supabase.com) (paket gratis cukup).
2. Buka **SQL Editor**, tempel isi `schema.sql`, klik **Run**. Lalu lakukan hal yang sama untuk `storage.sql`.
3. Buka **Project Settings > API**, salin **Project URL** dan **service_role key** (atau secret key `sb_secret_...`).
4. Di folder `backend`, salin `.env.example` menjadi `.env`, lalu isi `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY`.
5. Jalankan `npm run dev`, lalu buka `http://localhost:3000/api/health/db`. Hasil yang diharapkan:
   ```json
   { "status": "ok", "database": "terhubung" }
   ```
   Kalau tabel belum dibuat, endpoint membalas 503 dengan petunjuk menjalankan `schema.sql`.

> Service role key melewati semua aturan keamanan database. Jangan taruh di frontend, jangan kirim di chat grup, dan jangan commit `.env`.

## Pengujian

Skema sudah diuji di PostgreSQL 16 dengan role tiruan Supabase (`anon`, `authenticated`, `service_role`):
dapat dijalankan ulang tanpa error, 10 jenis data tidak valid ditolak, alur status berjalan, RLS memblokir `anon` dan `authenticated`, dan penghapusan bertingkat bekerja.
