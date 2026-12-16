# Endpoint Backend (versi baru)

Dokumen ini adalah kontrak **satu-satunya backend** (`backend/`). `docs/API.md` adalah kontrak lama (model harga A4/F4/A3, bukti bayar, stok, keuangan) dan tidak dipakai lagi.
Base URL: `http://localhost:3000/api` (lokal) atau alamat Railway. Semua body dan respons JSON.
Error selalu berbentuk `{ "message": "teks yang boleh ditampilkan ke pengguna" }`. Terlalu banyak permintaan dari satu IP: `429` dengan header `Retry-After`.

## Identitas pemanggil

| Peran | Header |
|---|---|
| Pelanggan (tanpa akun) | `X-Client-Id: <UUID>`; buat sekali di browser dengan `crypto.randomUUID()` lalu simpan di localStorage |
| Admin | `Authorization: Bearer <token>` dari `POST /auth/login` (berlaku 12 jam) |

## Ringkasan

| Method | Path | Akses | Keterangan |
|---|---|---|---|
| GET | `/health` | publik | Server hidup |
| GET | `/health/db` | publik | Koneksi Supabase (503 bila belum siap) |
| GET | `/health/ai` | publik | Mode analisis (`ai`/`tiruan`), status layanan model, isi antrian (503 bila layanan model tidak bisa dihubungi) |
| GET | `/tarif` | publik | Daftar tarif dan batas kelas warna |
| POST | `/auth/login` | publik | Login admin, `{ username, password }` -> `{ token, berlakuJam }`. Maks. 10 percobaan/menit per IP |
| GET | `/config` | publik | Info toko + status buka: `{ shop: { name, address, wa, open, close, mode }, isOpen }` |
| PUT | `/config` | admin | Ubah info toko; `mode`: `auto` (ikut jam WIB), `open`, `closed` |
| POST | `/orders` | pelanggan | Buat pesanan, terima signed upload URL per berkas |
| POST | `/orders/:code/upload-url` | pemilik | Signed upload URL baru (bila yang lama kedaluwarsa) |
| POST | `/orders/:code/upload-selesai` | pemilik | Konfirmasi upload; backend mengecek Storage lalu memulai analisis di latar belakang (`202`) |
| GET | `/orders/:code/status` | pemilik / admin | Status ringkas untuk polling: `{ statusAnalisis, pesanAnalisis, hargaEstimasi, totalHalaman, selesai }` |
| GET | `/orders/mine` | pelanggan | Pesanan milik `X-Client-Id`, terbaru dulu (maks. 50) |
| GET | `/orders/:code` | pemilik / admin | Detail pesanan + hasil analisis per halaman |
| GET | `/orders` | admin | Semua pesanan, `?status=belum_selesai\|selesai&limit=50&offset=0` |
| PATCH | `/orders/:code` | admin | Ubah `status`, `catatanAdmin`, `hargaFinal` |
| GET | `/orders/:code/berkas/:idx` | admin | Signed URL unduhan PDF (berlaku 5 menit) |
| POST | `/orders/:code/analisis-ulang` | admin | Jadwalkan ulang analisis pesanan berstatus `gagal` (`202`; `409` bila bukan `gagal`) |

## POST /orders

Body:
```json
{
  "nama": "Rina Aulia",
  "noWa": "081234567890",
  "jenisKertas": "A4",
  "rangkap": 2,
  "laminating": false,
  "catatan": "jilid di kiri",
  "berkas": [{ "nama": "bab1.pdf", "ukuran": 120331, "jumlahHalaman": 12 }]
}
```
- `jenisKertas`: salah satu kunci di `GET /tarif` (`A4`, `Legal`, `Kertas Sertif`).
- `berkas`: 1–20 file PDF, maks. 10 MB per file, 1–300 halaman.
- Respons `201`: pesanan (format di bawah) dengan `statusAnalisis: "menunggu_upload"`, ditambah:
  ```json
  {
    "upload": [{ "idx": 0, "nama": "bab1.pdf", "path": "orders/GM-261215-K7QX/0.pdf", "token": "...", "signedUrl": "https://..." }],
    "uploadBerlakuMenit": 120
  }
  ```
- Status `400` untuk input salah, `413` untuk file terlalu besar.

## Alur upload (Tahap 6)

1. `POST /orders` dengan metadata berkas, simpan `code` dan daftar `upload`.
2. Unggah tiap file **langsung ke Supabase Storage** memakai `path` dan `token`:
   ```js
   import { createClient } from "@supabase/supabase-js";
   // Di frontend pakai PUBLISHABLE/ANON key (aman di browser), JANGAN service role key.
   const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

   for (const u of pesanan.upload) {
     const file = berkasDipilih[u.idx]; // objek File dari <input type="file">
     const { error } = await supabase.storage.from("order-files").uploadToSignedUrl(u.path, u.token, file, { contentType: "application/pdf" });
     if (error) throw error;
   }
   ```
   Anon key tidak bisa membaca tabel atau bucket (RLS + bucket privat); token hanya mengizinkan unggah ke path itu.
3. `POST /orders/:code/upload-selesai`. Backend memastikan semua file ada di Storage (PDF, maks. 10 MB), lalu memasukkan pesanan ke antrian analisis. Respons **`202`** berisi pesanan dengan `statusAnalisis: "dihitung"`.
   - Bila ada file yang belum terunggah: `400` dengan daftar nama file yang kurang.
   - Aman dipanggil ulang: bila sudah dikonfirmasi, cukup mengembalikan data pesanan.
4. **Polling** `GET /orders/:code/status` setiap 2–3 detik sampai `selesai: true`:
   ```json
   { "code": "GM-261215-K7QX", "statusAnalisis": "siap", "pesanAnalisis": null, "status": "belum_selesai",
     "totalHalaman": 3, "hargaEstimasi": 2000, "selesai": true }
   ```
   - `siap`: ambil detail lengkap dengan `GET /orders/:code` lalu tampilkan harga.
   - `gagal`: tampilkan `pesanAnalisis` apa adanya (sudah dalam bahasa pengguna, mis. PDF rusak atau layanan sedang tidak tersedia).
   - Analisis biasanya selesai dalam hitungan detik; bila lebih dari ~3 menit, tampilkan bahwa pesanan sedang diproses dan admin akan menindaklanjuti.
5. URL upload berlaku 2 jam. Bila kedaluwarsa sebelum konfirmasi, minta yang baru: `POST /orders/:code/upload-url` (`409` bila sudah dikonfirmasi). Pesanan yang tidak pernah diunggah dihapus otomatis setelah 24 jam.

Analisis memakai layanan model `ai-service` bila `AI_URL` diisi di backend; tanpa itu backend memakai analisis **tiruan** (bukan isi PDF). Lihat `docs/api/kontrak-layanan-analisis.md`.

## GET /orders/:code/berkas/:idx (admin)

```json
{ "idx": 0, "nama": "bab1.pdf", "url": "https://...", "berlakuDetik": 300 }
```
Buka `url` untuk mengunduh PDF dengan nama aslinya. `409` bila berkas belum diunggah pelanggan.

## Format pesanan

```json
{
  "code": "GM-261215-K7QX",
  "status": "belum_selesai",
  "statusAnalisis": "siap",
  "pesanAnalisis": null,
  "nama": "Rina Aulia",
  "noWa": "081234567890",
  "jenisKertas": "A4",
  "rangkap": 2,
  "laminating": false,
  "catatan": "jilid di kiri",
  "totalHalaman": 12,
  "harga": {
    "estimasi": 11000,
    "mentah": 10866.67,
    "rincian": { "cetakBw": 4666.67, "cetakWarna": 6200, "laminating": 0 },
    "versiTarif": "v0-simulasi",
    "tarifSimulasi": false,
    "final": null
  },
  "berkas": [{
    "idx": 0, "nama": "bab1.pdf", "ukuran": 120331, "jumlahHalaman": 12, "uploadSelesai": false,
    "halaman": [{ "no": 1, "persenWarna": 0, "kelasWarna": 0 }]
  }],
  "ringkasanHalaman": { "bw": 7, "warna": { "10": 2, "70": 3 } },
  "createdAt": "2026-12-15T02:00:01.000Z",
  "updatedAt": "2026-12-15T02:00:03.000Z",
  "selesaiAt": null
}
```
- `harga` bernilai `null` selama analisis belum `siap`.
- `berkas[].halaman` dan `ringkasanHalaman` hanya ada di detail (`GET /orders/:code` dan respons `POST`), tidak di daftar.
- `catatanAdmin` hanya muncul untuk admin. Untuk admin, tiap halaman juga memuat `confidence` (keyakinan model, 0–1) dan `perluDicek` (`true` bila di bawah `AMBANG_CONFIDENCE`, bawaan 0,6), dan `ringkasanHalaman.perluDicek` berisi jumlahnya.
- `totalHalaman` dan `jumlahHalaman` per berkas diperbarui dengan jumlah halaman sebenarnya hasil analisis.
- Pesanan milik orang lain dijawab `404`, sama seperti kode yang tidak ada.

## PATCH /orders/:code (admin)

```json
{ "status": "selesai", "catatanAdmin": "Sudah diambil", "hargaFinal": 11000 }
```
Semua kolom opsional, minimal satu. `selesaiAt` terisi otomatis saat status `selesai` dan kosong lagi saat kembali `belum_selesai`.
