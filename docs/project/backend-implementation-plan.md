# Implementation Plan Backend (Express)

Penanggung jawab: Cut Fenny Nandalita (AI Full-Stack Developer)
Dikerjakan per tahap. Setiap tahap diperiksa dulu sebelum lanjut ke tahap berikutnya.
Tidak ada commit tanpa izin pemilik repo.

## Keputusan dari diskusi mentor (5 Desember 2026)

| Topik | Keputusan |
|---|---|
| Deploy | Vercel (frontend), Railway (backend), Supabase (database + storage) sudah tepat. Mulai dengan paket gratis, evaluasi pemakaian 2-3 bulan sebelum mempertimbangkan berbayar dan domain. |
| Kapasitas Supabase | Waspadai batas kapasitas (sekitar 1 GB). Batasi ukuran file dan hapus berkas pesanan secara berkala. |
| Arsitektur | Frontend hanya lewat REST API, tidak mengakses database langsung. Harga wajib dihitung di server. Frontend boleh menghitung pratinjau sederhana, tetapi angka resmi dari backend. |
| Identitas pelanggan | Pelanggan tanpa akun dikenali lewat ID klien berbentuk UUID. Login Google atau email disediakan sebagai pilihan, bukan kewajiban. Referensi alur: ESB Order (pemesanan tanpa login, login opsional). |
| Admin | JWT dari `POST /auth/login`. |
| Upload berkas | Signed URL: frontend kirim metadata ke Express, Express membuat signed URL dengan nama file dari server, frontend unggah langsung ke Supabase Storage, frontend memberi tahu Express, Express mengecek objek di Storage. |
| Analisis warna | Dijalankan di latar belakang (rawan timeout jika ditunggu dalam satu request). Status pesanan "sedang dihitung", frontend mengecek dengan polling. Layanan Python mengunduh berkas dari Storage. |
| Hasil analisis | Disimpan per halaman (persentase dan kelas warna) supaya admin bisa melihat halaman mana yang berwarna. |

## Tahap 1. Setup Express (selesai)
- `backend/package.json` (ES module, Node 20+), dependensi: `express`, `cors`, `dotenv`
- `src/app.js`: CORS (izinkan header `Authorization`, `X-Client-Id`, `Content-Type`), parser JSON, prefix `/api`
- `src/server.js`: membaca `.env`, menjalankan server di `PORT` (default 3000, sama dengan proxy Vite)
- `GET /api/health` -> `200 { status: "ok", time }`
- Format error `{ "message": "..." }` untuk 404, 400 (JSON rusak) dan 500
- `.env.example` (PORT, CORS_ORIGIN)

## Tahap 2. Konfigurasi tarif (selesai)
- Salin `tarif.json` ke `src/config/tarif.json`
- `src/config/tarif.js`: memuat dan memvalidasi (jenis kertas, kelas warna, tarif per kelas, laminating, pembulatan). Server gagal start dengan pesan jelas kalau tarif rusak
- Salin `konfigurasi_kelas.json` (batas kelas warna) sebagai konfigurasi terpisah, dipakai bersama tim AI
- `GET /api/tarif` (publik) supaya frontend menampilkan daftar harga dan menghitung pratinjau dari sumber yang sama
- Tes: `npm test` (8 tes validasi konfigurasi)

## Tahap 3. Modul hitung harga (selesai)
- `src/services/harga.js`:
  - `hitungHarga({ jenisKertas, halamanBw, halamanWarna: { 10, 30, 70, 100 }, rangkap, laminating })` -> `{ totalHalaman, totalLembar, rincian, hargaMentah, hargaEstimasi, tarifSimulasi, versiTarif }`
  - `kelasDariPersen(persen)` dan `ringkasHalaman(daftarPersen)` untuk mengubah hasil analisis per halaman menjadi jumlah halaman per kelas (dipakai di Tahap 7)
  - Input tidak valid -> `HargaError` (status 400) dengan pesan yang bisa ditampilkan ke pengguna
- Aturan dari `tarif.json`: B/W Rp1.000 per 3 lembar, tarif per kelas warna, laminating per lembar, pembulatan sekali di akhir (ke atas, kelipatan 1.000, minimum 1.000, toleransi 1e-6)
- Tes (`npm test`): 35 kasus uji, 1.131 pesanan sintetis, 30 kombinasi tarif, pembulatan, validasi input, kelas warna. Data uji di `test/fixtures/`
- Koordinasi: modul harga di project plan adalah tugas Syifaunnisa. Aturan dan kasus ujinya dari Syifaunnisa, kode diintegrasikan di backend

## Tahap 4. Database Supabase (selesai)
- `docs/database/schema.sql`: tabel `orders`, `order_files`, `order_pages`; tipe `status_pesanan` (`belum_selesai` / `selesai`) dan `status_analisis` (`menunggu_upload` -> `dihitung` -> `siap` / `gagal`); trigger `updated_at`; RLS menyala tanpa policy (hanya service role/backend yang bisa akses)
- `docs/database/storage.sql`: bucket privat `order-files` (PDF, maks. 10 MB, sementara sampai batas disepakati tim)
- `docs/database/README.md`: struktur tabel, aturan yang dijaga database, dan langkah setup Supabase
- Tarif tetap di `tarif.json` (bukan tabel); setiap pesanan menyimpan `versi_tarif`
- Kolom `harga_final` disiapkan nullable, menunggu keputusan tim soal harga yang dikonfirmasi admin
- `src/config/supabase.js`: klien Supabase (service role, hanya di server); server tetap jalan tanpa konfigurasi, endpoint database membalas 503 dengan pesan jelas
- `GET /api/health/db`: cek koneksi dan keberadaan tabel
- Diuji di PostgreSQL 16 dengan role tiruan Supabase: idempoten, 10 jenis data tidak valid ditolak, alur status, RLS, penghapusan bertingkat. Tes backend: 23 lolos
- Yang dilakukan pemilik akun: buat project Supabase, jalankan kedua file SQL, isi `.env`

## Tahap 5. Endpoint pesanan dasar (selesai)
- Pelanggan (`X-Client-Id` UUID): `POST /api/orders`, `GET /api/orders/mine`, `GET /api/orders/:code` (hanya pesanan sendiri; milik orang lain = 404)
- Admin: `GET /api/orders` (filter status, paginasi), `PATCH /api/orders/:code` (status, catatan admin, harga final), dan detail pesanan siapa pun
- Penjaga admin SEMENTARA: `Authorization: Bearer <ADMIN_API_KEY>` (min. 16 karakter, perbandingan waktu-konstan), diganti JWT di Tahap 8
- Kode pesanan `GM-YYMMDD-XXXX` (tanggal WIB, tanpa huruf I/O/0/1), dicoba ulang otomatis bila bentrok
- Validasi input dengan pesan berbahasa Indonesia; batas di `src/config/batas.js` (20 berkas, 10 MB, 300 halaman, rangkap 1-100)
- Harga selalu dihitung server dari hasil analisis per halaman; analisis TIRUAN (`src/services/analisis.js`) sampai layanan Python siap
- Bila menyimpan berkas gagal, pesanan dihapus lagi; bila analisis gagal, pesanan tetap ada dengan `statusAnalisis: "gagal"`
- Struktur: `routes` -> `controllers` -> `services/pesanan.js` (logika) -> `repositories/supabase.js` (kueri)
- Dokumentasi untuk frontend: `docs/api/endpoint-backend.md`
- Tes: 42 lolos (alur HTTP lengkap dengan repo tiruan di memori + susunan kueri Supabase dengan klien tiruan). Uji ke Supabase sungguhan menunggu project Supabase tersambung

## Tahap 6. Upload berkas lewat signed URL (selesai)
1. `POST /api/orders`: pesanan dicatat `menunggu_upload`, dibalas signed upload URL per berkas (path `orders/<kode>/<idx>.pdf` ditentukan server, berlaku 2 jam)
2. Frontend mengunggah langsung ke Supabase Storage dengan `uploadToSignedUrl` (anon/publishable key)
3. `POST /api/orders/:code/upload-selesai`: backend mengecek semua objek ada di Storage, ukuran 1 byte-10 MB, tipe PDF; ukuran disimpan dari Storage (bukan dari klien); lalu analisis (masih tiruan, sinkron)
- Kunci status bersyarat (`menunggu_upload` -> `dihitung`) agar konfirmasi ganda/bersamaan hanya menganalisis sekali
- `POST /api/orders/:code/upload-url`: URL baru bila kedaluwarsa (409 setelah dikonfirmasi)
- `GET /api/orders/:code/berkas/:idx` (admin): signed URL unduhan 5 menit dengan nama file asli
- Gagal membuat signed URL: pesanan dihapus lagi
- `src/repositories/storage.js` untuk semua akses Storage
- Tes: 56 lolos (termasuk kondisi balapan dengan latensi tiruan; terbukti gagal bila kunci dilepas)
- Uji ke Supabase sungguhan: `npm run uji:upload` (server harus berjalan)
- Belum: pembersihan otomatis pesanan yang tidak pernah diunggah dan berkas lama (kapasitas Supabase), dijadwalkan bersama Tahap 7

## Tahap 7. Analisis di latar belakang + polling (selesai, 16 Des 2026)
- Keputusan tim (15 Des 2026): **model AI menentukan persen warna dan kelas tarif** per halaman; backend memakai kelas dari model apa adanya untuk harga (hanya memvalidasi). Harga dihitung di backend, bukan di layanan AI
- Alur: `upload-selesai` -> status `dihitung` -> antrian (`src/services/antrianAnalisis.js`, maks. `ANALISIS_KONKURENSI` bersamaan) -> unduh PDF dari Storage -> `POST {AI_URL}/predict` (format `ai-service`) -> validasi -> simpan per halaman + `confidence` -> harga -> `siap`/`gagal`
- `GET /api/orders/:code/status` untuk polling; `upload-selesai` membalas `202`
- `src/services/klienAi.js`: timeout per berkas, percobaan ulang untuk gangguan sementara (408/429/5xx/putus), tanpa ulang untuk berkas ditolak (4xx) atau kunci ditolak; pesan untuk pelanggan dibedakan (PDF rusak, layanan tidak tersedia, hasil tidak valid)
- Validasi hasil model: jumlah halaman 1-300, halaman 1..N lengkap tanpa ganda, persen 0-100, kelas 0/10/30/70/100, confidence 0-1. Jumlah halaman sebenarnya menggantikan angka dari pelanggan
- Admin: `confidence` dan tanda `perluDicek` per halaman; `POST /api/orders/:code/analisis-ulang` untuk pesanan `gagal`
- Ketahanan: saat server start, pesanan `dihitung` yang terputus dijadwalkan ulang; penyapu tiap 5 menit menjadwalkan ulang yang macet > 15 menit dan menghapus pesanan `menunggu_upload` > 24 jam beserta berkasnya; proses ulang mengganti hasil lama (tidak ganda)
- `GET /api/health/ai`; server menolak start bila konfigurasi analisis salah; mode `tiruan` bila `AI_URL` kosong
- Migrasi `002_confidence_halaman.sql` (kolom `confidence`, indeks status analisis); diuji di PostgreSQL: database lama + migrasi identik dengan skema baru
- Tes: 87 lolos (17 khusus Tahap 7 dengan server tiruan berformat sama dengan `ai-service`; uji "rusak sengaja" untuk percobaan ulang dan proses ulang)
- Belum diuji dengan model asli dari sini (PyTorch tidak bisa dipasang di VM); uji akhir: `AI_URL` ke layanan Railway lalu `npm run uji:upload`
- Permintaan ke tim AI: kunci akses, batas 300 halaman, konsistensi kelas vs persen (lihat kontrak bagian 3)

## Tahap 8. Autentikasi admin (selesai, 15 Des 2026)
- `POST /api/auth/login` -> JWT HS256 (12 jam); password admin disimpan sebagai hash scrypt di `.env` (`ADMIN_PASSWORD_HASH`, dibuat dengan `npm run hash -- "password"`)
- Menggantikan `ADMIN_API_KEY` sementara; semua endpoint admin memakai `Authorization: Bearer <token>`
- Pembatas permintaan per IP: login 10/menit, tulis pesanan 20/menit (bisa diubah lewat `.env`)
- Konfigurasi toko: `GET /api/config` (publik), `PUT /api/config` (admin); tabel `shop_config` (migrasi `001`)
- Login pelanggan (Google/email) tetap opsional, dikerjakan setelah alur utama MVP berjalan

## Penggabungan backend (15 Des 2026)
Repo sempat memiliki dua backend: `backend/` dan `backend-tes/` (Ainurrahmahputri, 8 Des, mengikuti `docs/API.md` lama). Disatukan menjadi **`backend/` saja**:
- Diambil dari `backend-tes`: JWT + hash scrypt (`src/utils/keamanan.js`), pembatas permintaan, skrip `npm run hash`, konfigurasi toko (kunci JSON sama dengan frontend)
- Tidak diambil (di luar MVP atau sudah diganti): bukti bayar + cek AI, stok, keuangan, QRIS/foto toko, rumus harga A4/F4/A3, upload multipart, kontrak AI `/price`
- `backend-tes/` dihapus; kodenya tetap ada di riwayat Git (commit `6853736`, PR #2)
- Frontend perlu disesuaikan ke kontrak `docs/api/endpoint-backend.md`

## Untuk tim lain
- Frontend (Ainur): ganti `clientId()` di `frontend/src/api/client.js` dari `Math.random` ke `crypto.randomUUID()`; sesuaikan alur upload ke signed URL dan polling status analisis
- AI (Nabil, Raihan): layanan Python menerima ID/path berkas, mengunduh dari Storage, mengembalikan persentase dan kelas warna per halaman. Format request/response disepakati sebelum Tahap 7

## Perlu keputusan tim: batas kelas warna
`konfigurasi_kelas.json` memakai batas 10 / 45 / 70 / 100 (halaman 10-45% masuk kelas 30), tetapi label di `label_halaman.csv` (dataset AI) memakai aturan bulatkan ke atas 10 / 30 / 70 / 100 (cocok 1.000 dari 1.000 halaman). Akibatnya 88 halaman dengan warna 30-45% dihargai Rp600 menurut konfigurasi, tetapi Rp700 menurut label.
- Tanyakan ke Pak Herman: halaman 40% warna dikenai tarif 30% atau 70%?
- Setelah diputuskan, cukup ubah `backend/src/config/konfigurasi_kelas.json` (dan samakan dengan dataset AI). Kode tidak perlu diubah.

## Belum terjawab mentor
- Perlu model ML/DL, atau pengolahan citra (rasio piksel berwarna) sudah cukup untuk learning path AI Engineer?
- Perlu kolom terpisah untuk estimasi sistem dan harga yang dikonfirmasi admin?
- Fitur pembayaran, stok dan keuangan di frontend (di luar cakupan MVP): dihapus atau dipertahankan sebagai fitur tambahan?

## Konflik yang harus diputuskan sebelum Tahap 3 dan 5
`docs/API.md` masih memakai model harga dan status versi lama, yang berbeda dengan `tarif.json` dan project plan:

| Bagian | docs/API.md | tarif.json / project plan |
|---|---|---|
| Ukuran kertas | A4, F4, A3 | A4, Legal, Kertas Sertif |
| Warna | `bw` / `color` per pesanan | B/W + kelas warna 10/30/70/100 per halaman |
| Layanan tambahan | jilid (staples, spiral) | laminating; jilid belum punya tarif |
| Pembulatan | tidak ada | ke atas kelipatan 1.000, minimum 1.000 |
| Status | 7 status + alur bukti bayar | belum selesai / selesai |
| Upload | multipart ke Express | signed URL ke Supabase Storage (keputusan mentor) |
| Pembayaran, stok, keuangan | ada endpoint | di luar cakupan MVP |

Usulan: backend mengikuti `tarif.json`, project plan dan keputusan mentor, lalu `docs/API.md` dan frontend diperbarui menyesuaikan.
