# Database (Supabase)

| File | Isi |
|---|---|
| `schema.sql` | Semua tabel (sudah mencakup migrasi 001–007), tipe status, trigger `updated_at`, dan Row Level Security |
| `storage.sql` | Dua bucket privat: `order-files` (PDF, maks. 10 MB) dan `bukti-bayar` (foto JPEG, maks. 5 MB) |
| `migrasi/` | Untuk database yang **sudah dibuat lebih dulu**. Database baru tidak perlu menjalankannya |

Migrasi di `migrasi/` dijalankan berurutan, masing-masing sekali. Semuanya aman dijalankan ulang.

| Migrasi | Isi | Perlu bila database... |
|---|---|---|
| `001_shop_config.sql` | Tabel konfigurasi toko | dibuat sebelum 15 Des 2026 |
| `002_confidence_halaman.sql` | Kolom keyakinan model per halaman + indeks status analisis | dibuat sebelum 16 Des 2026 |
| `003_bukti_bayar.sql` | Kolom `metode_bayar` dan `bukti_at`, bucket `bukti-bayar` | belum punya bukti bayar |
| `004_status_akun_keuangan.sql` | Kolom `tahap`, tabel `akun_pelanggan` dan `pengeluaran` | belum punya akun pelanggan |
| `005_harga_jam_saran_stok.sql` | Kolom `jilid`, `sisi`, `ambil_at`, `saran`, tabel `harga_toko` dan `stok` | belum punya harga admin dan stok |
| `006_chatbot.sql` | Tabel `chat_messages` (riwayat chatbot per perangkat) | belum punya tabel riwayat chat |
| `007_mode_warna.sql` | Kolom `orders.mode_warna` (`auto` / `bw`) | belum punya pilihan mode warna |

## Struktur tabel

```
orders (1) ──< order_files (banyak) ──< order_pages (banyak)
```

- **orders**: satu pesanan. Opsi cetak, status analisis (`menunggu_upload` → `dihitung` → `siap` / `gagal`), estimasi harga beserta rinciannya dan versi tarif yang dipakai, status pesanan (`belum_selesai` / `selesai`).
- **order_files**: berkas PDF dalam pesanan. File aslinya ada di Storage; tabel ini menyimpan nama asli, path di bucket (ditentukan server), ukuran, jumlah halaman, dan tanda upload selesai.
- **shop_config**: satu baris berisi info toko (nama, alamat, WA, jam buka/tutup, mode), diubah admin lewat `PUT /api/config`.
- **order_pages**: hasil analisis warna per halaman (persentase dan kelas 0/10/30/70/100), supaya admin bisa melihat halaman mana yang berwarna.
- **akun_pelanggan**: akun opsional pelanggan (nomor WA + PIN 6 angka yang di-hash dengan scrypt). Hanya menyimpan `client_id` milik pelanggan agar riwayat pesanan bisa dibuka dari perangkat lain, plus hitungan salah PIN dan waktu kunci sementara.
- **pengeluaran**: catatan pengeluaran toko untuk halaman Keuangan admin (tanggal, keterangan, jumlah rupiah).
- **harga_toko**: satu baris berisi harga yang diubah admin (kertas, warna, laminating, jilid). Menimpa angka dasar di `tarif.json`.
- **stok**: satu baris berisi daftar bahan toko (kertas, toner, dst.) beserta jumlah dan batas minimum.

Kolom tambahan di `orders`: `jilid` (`none`/`staples`/`spiral`), `sisi` (`1`/`2`; disimpan tetapi belum memengaruhi harga), `ambil_at` (jam ambil pilihan pelanggan), `metode_bayar` dan `bukti_at` (foto bukti bayar), serta `tahap` (`dikonfirmasi`/`dicetak`/`siap`/`ditolak`, diatur admin). Di `order_files` ada `saran`, yaitu saran kualitas dari AI untuk berkas itu.

Tarif dasar ada di `backend/src/config/tarif.json` (tercatat di Git). Harga yang diubah admin disimpan di `harga_toko` dan menimpa angka dasar itu, dan setiap pesanan menyimpan `versi_tarif` yang dipakai saat dihitung.

## Aturan yang dijaga database

- Format kode pesanan `GM-YYMMDD-XXXX`, nomor WA 8–15 digit, rangkap 1–100, catatan maks. 500 karakter.
- Harga hanya boleh terisi setelah `status_analisis = 'siap'`.
- `status = 'selesai'` wajib disertai `selesai_at`, dan sebaliknya.
- Persentase warna 0–100, kelas warna hanya 0/10/30/70/100, satu baris per halaman.
- `jilid`, `sisi`, `metode_bayar`, dan `tahap` hanya menerima nilai yang terdaftar. `pengeluaran.jumlah` harus lebih dari 0. `shop_config`, `harga_toko`, dan `stok` hanya boleh satu baris.
- Menghapus pesanan otomatis menghapus berkas dan hasil analisisnya.
- **RLS menyala tanpa policy**: anon key dan pengguna login tidak bisa membaca/menulis apa pun. Hanya backend (service role key) yang bisa mengakses.

## Cara setup

1. Buat project di [supabase.com](https://supabase.com) (paket gratis cukup).
2. Buka **SQL Editor**, tempel isi `schema.sql`, klik **Run**. Lalu lakukan hal yang sama untuk `storage.sql`. Database baru **tidak perlu** menjalankan migrasi.
   Untuk database yang sudah berjalan: jalankan migrasi yang belum pernah dijalankan, berurutan (lihat tabel di atas), jangan menjalankan ulang `schema.sql`. Kalau ragu migrasi mana yang sudah jalan, jalankan semuanya; aman diulang.
3. Buka **Project Settings > API**, salin **Project URL** dan **service_role key** (atau secret key `sb_secret_...`).
4. Di folder `backend`, salin `.env.example` menjadi `.env`, lalu isi `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY`.
5. Jalankan `npm run dev`, lalu buka `http://localhost:3000/api/health/db`. Hasil yang diharapkan:
   ```json
   { "status": "ok", "database": "terhubung" }
   ```
   Kalau tabel belum dibuat, endpoint membalas 503 dengan petunjuk menjalankan `schema.sql`.

> Service role key melewati semua aturan keamanan database. Jangan taruh di frontend, jangan kirim di chat grup, dan jangan commit `.env`.

## Pengujian

Skema diuji di PostgreSQL dengan role tiruan Supabase (`anon`, `authenticated`, `service_role`):
- `schema.sql` + `storage.sql` dapat dijalankan ulang tanpa error.
- Hasilnya identik dengan skema lama ditambah migrasi 001–007 (kolom, constraint, indeks, RLS, hak akses, dan bucket sama persis).
- Data tidak valid ditolak (jilid, tahap, metode bayar, pengeluaran Rp0, baris kedua di tabel satu-baris).
- RLS memblokir `anon` dan `authenticated`, dan penghapusan bertingkat bekerja.
