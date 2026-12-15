# Graha Foto Copy — Backend

Backend Express untuk web pemesanan Graha Foto Copy. Mengikuti kontrak di `docs/API.md` pada repo frontend.

Alurnya: **Frontend (React) → REST API (Express, folder ini) → Supabase (database + penyimpanan file)**.
Hanya backend yang bicara ke Supabase. Frontend tidak pernah memegang kunci Supabase.

## Isi folder

| Path | Fungsi |
|---|---|
| `src/server.js` | Titik masuk. Memilih penyimpanan, lalu menyalakan server. |
| `src/app.js` | Daftar rute (`/api/...`), CORS, pembatas permintaan, penanganan error. |
| `src/service.js` | Aturan bisnis: validasi, hitung harga, alur status, cek bukti bayar. |
| `src/pricing.js` | Rumus harga (sama dengan frontend). Server selalu menghitung ulang. |
| `src/security.js` | JWT admin dan hash password (scrypt). |
| `src/ai.js` | Penyambung ke layanan AI (cek bukti bayar dan harga dokumen). |
| `src/repo/memory.js` | Penyimpanan di memori, untuk coba-coba tanpa Supabase. Data hilang saat server mati. |
| `src/repo/supabase.js` | Penyimpanan sungguhan di Supabase. |
| `supabase/schema.sql` | Tabel dan bucket. Dijalankan sekali di Supabase. |
| `test/` | Tes otomatis (`npm test`). |

## 1. Coba di laptop tanpa Supabase (mode memori)

Syarat: Node.js 20 atau lebih baru.

```bash
npm install
cp .env.example .env     # Windows: copy .env.example .env
npm run dev
```

Server jalan di `http://localhost:3000`. Cek: buka `http://localhost:3000/api/health`, harus muncul `{"ok":true}`.

Di mode memori, login admin bawaan: **admin** / **graha2026**. Server akan memberi peringatan di terminal. Jangan dipakai di internet.

### Sambungkan frontend

Di folder frontend, buat file `.env.local`:

```
VITE_API_URL=http://localhost:3000/api
```

Lalu `npm run dev` di frontend, dan di `.env` backend isi `FRONTEND_ORIGIN=http://localhost:5173`.
Kalau `VITE_API_URL` kosong, frontend kembali ke mode demo (data di browser saja).

## 2. Pakai Supabase

1. Buat project di supabase.com.
2. Buka **SQL Editor**, tempel isi `supabase/schema.sql`, klik **Run**.
3. Buka **Project Settings → API**. Salin **Project URL** dan kunci **service_role**.
4. Buat hash password admin:
   ```bash
   npm run hash -- "password-admin-kamu"
   ```
   Salin hasilnya (diawali `scrypt$`).
5. Isi `.env`:
   ```
   SUPABASE_URL=...
   SUPABASE_SERVICE_KEY=...        # service_role, RAHASIA
   JWT_SECRET=...                  # acak, minimal 32 karakter
   ADMIN_USER=admin
   ADMIN_PASSWORD_HASH=scrypt$...
   FRONTEND_ORIGIN=http://localhost:5173
   ```
   Contoh membuat `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
6. `npm start`. Terminal akan menulis mode **supabase**.

**Aturan keamanan:** kunci `service_role` hanya boleh ada di `.env` server dan di variabel Railway. Jangan di frontend, jangan di GitHub. `.env` sudah ada di `.gitignore`.

## 3. Deploy

**Backend di Railway**
1. Upload folder ini ke repo GitHub (terpisah dari frontend, atau folder `backend/`).
2. Railway → New Project → Deploy from GitHub.
3. Tab **Variables**: isi semua variabel dari `.env` (kecuali `PORT`, Railway mengisinya sendiri).
4. Set `FRONTEND_ORIGIN` ke alamat Vercel, contoh `https://graha-foto-copy.vercel.app`. Boleh beberapa, pisahkan koma.
5. Catat alamat publik Railway.

**Frontend di Vercel**
- Environment Variable: `VITE_API_URL=https://<alamat-railway>/api`, lalu redeploy.

## 4. Layanan AI (opsional)

Kosongkan `AI_URL` kalau AI belum siap. Hasilnya:
- Bukti bayar tidak ditolak otomatis; statusnya "menunggu" dan admin yang mengecek.
- Harga dihitung dengan tarif tetap, pesanan langsung berstatus `draft`.

Kalau `AI_URL` diisi, backend memanggil:
- `POST {AI_URL}/check` — multipart `file` (gambar bukti) + `total`. Balasan JSON: `is_payment_proof`, `successful`, `amount`, `method`, `datetime`, `suspicious`, `note`.
- `POST {AI_URL}/price` — multipart `data` (JSON opsi pesanan) + `files`. Balasan JSON: `{ "total": 12345 }`.

**Kontrak `/price` ini asumsi saya.** Sesuaikan dengan tim AI. Kalau layanan AI mati, lambat (`AI_TIMEOUT_MS`), atau membalas rusak, backend tidak menolak pelanggan: bukti dicek manual, harga pakai tarif tetap.

## 5. Daftar rute

Semua di bawah `/api`. Admin = butuh header `Authorization: Bearer <token>` dari `POST /auth/login`.

| Metode | Rute | Akses |
|---|---|---|
| POST | `/auth/login` | publik |
| GET | `/config` | publik |
| PUT | `/config`, `/config/photo`, `/config/qris` | admin |
| DELETE | `/config/photo` | admin |
| POST | `/orders` | pelanggan (`X-Client-Id`) |
| GET | `/orders/mine` | pelanggan |
| POST | `/orders/:code/proof` | pemilik pesanan |
| GET | `/orders`, `/orders/:code/files/:index`, `/orders/:code/proof` | admin |
| PATCH | `/orders/:code` | admin |
| GET/PUT | `/inventory` | admin |
| GET/POST/DELETE | `/finance/expenses` | admin |

Coba di Postman: login dulu, salin `token`, tempel sebagai Bearer token.

## 6. Tes

```bash
npm test
```

36 tes mencakup: JWT, hash password, rumus harga, validasi input, batas ukuran file, kepemilikan pesanan, alur status admin, cek bukti, harga lewat AI, stok, pengeluaran.

## Batas yang perlu diketahui

- **Jumlah halaman dikirim frontend** (dibaca di browser). Server tidak membuka PDF untuk menghitung ulang. Kalau layanan AI sudah membaca dokumen dan memberi harga, masalah ini hilang untuk harga. Tanpa AI, orang yang sengaja bisa mengirim jumlah halaman palsu.
- **Pelanggan tanpa login** dikenali dari ID acak di browser (`X-Client-Id`). Itu bukan akun: ganti browser atau hapus data situs berarti riwayat pesanan tidak terlihat lagi. Kode pesanan tidak bisa dipakai orang lain untuk mengirim bukti (dicek ke pemilik).
- **Ukuran berkas:** dokumen maks 2,5 MB, gambar maks 10 MB, bukti bayar maks 5 MB. File besar lewat Express memakan memori server. Untuk file besar, rencana lanjutan: unggah langsung ke Supabase Storage lewat signed URL.
- Bagian HTTP Express dan repo Supabase **belum pernah dijalankan** saat penulisan (lingkungan penulis tanpa internet). Logika bisnis sudah diuji. Jalankan langkah 1 dan 2 dan lapor kalau ada error.
