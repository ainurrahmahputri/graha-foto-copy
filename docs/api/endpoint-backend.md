# Endpoint Backend (versi baru)

Dokumen ini adalah kontrak **satu-satunya backend** (`backend/`). `docs/API.md` adalah kontrak lama (model harga A4/F4/A3) dan tidak dipakai lagi.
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
| GET | `/config` | publik | Info toko + status buka: `{ shop: { name, address, wa, open, close, mode, pay, qris }, isOpen }`. `pay` dan `qris` hanya ada bila sudah diisi admin |
| PUT | `/config` | admin | Ubah info toko; `mode`: `auto` (ikut jam WIB), `open`, `closed`. Boleh memuat `pay` (rekening dan e-wallet) dan `qris` (gambar, `null` untuk menghapus) |
| GET | `/harga` | publik | Harga yang berlaku (tarif dasar + perubahan admin) |
| PUT | `/harga` | admin | Ubah harga cetak, laminating, dan jilid |
| POST | `/orders` | pelanggan | Buat pesanan, terima signed upload URL per berkas |
| POST | `/orders/:code/upload-url` | pemilik | Signed upload URL baru (bila yang lama kedaluwarsa) |
| POST | `/orders/:code/upload-selesai` | pemilik | Konfirmasi upload; backend mengecek Storage lalu memulai analisis di latar belakang (`202`) |
| GET | `/orders/:code/status` | pemilik / admin | Status ringkas untuk polling: `{ statusAnalisis, pesanAnalisis, hargaEstimasi, totalHalaman, selesai }` |
| GET | `/orders/mine` | pelanggan | Pesanan milik `X-Client-Id`, terbaru dulu (maks. 50) |
| POST | `/orders/:code/bukti-url` | pemilik | Signed upload URL untuk foto bukti bayar (JPEG, maks. 5 MB) |
| POST | `/orders/:code/bukti-selesai` | pemilik | Konfirmasi foto bukti sudah terunggah, kirim metode bayar |
| GET | `/orders/:code/bukti` | admin | Signed URL untuk melihat foto bukti bayar (berlaku 5 menit) |
| GET | `/orders/:code` | pemilik / admin | Detail pesanan + hasil analisis per halaman |
| GET | `/orders` | admin | Semua pesanan, `?status=belum_selesai\|selesai&limit=50&offset=0` |
| PATCH | `/orders/:code` | admin | Ubah `status`, `tahap`, `catatanAdmin`, `hargaFinal` |
| GET | `/orders/:code/berkas/:idx` | admin | Signed URL unduhan PDF (berlaku 5 menit) |
| POST | `/orders/:code/analisis-ulang` | admin | Jadwalkan ulang analisis pesanan berstatus `gagal` (`202`; `409` bila bukan `gagal`) |
| POST | `/chat` | publik | Chatbot FAQ (harga, jam buka, cara pesan). Body `{ pesan }` (1-500 karakter) -> `{ jawaban, intent, sumber }`. Maks. 10 pertanyaan/menit per IP. Error: `400` pesan tidak valid, `429` terlalu banyak / kuota harian habis, `503` layanan chatbot tidak tersedia |
| GET | `/chat/riwayat` | pelanggan | Riwayat chatbot milik `X-Client-Id` (maks. 50 terbaru, terlama dulu): `{ pesan: [{ id, peran: "user"\|"bot", isi, intent, sumber, waktu }] }` |
| DELETE | `/chat/riwayat` | pelanggan | Hapus riwayat chatbot milik `X-Client-Id` (`204`) |
| POST | `/akun/daftar` | pelanggan | Daftar akun (nomor WA + PIN 6 angka), mengikat `X-Client-Id` ke akun |
| POST | `/akun/masuk` | publik | Masuk dari perangkat lain; mengembalikan `clientId` lama supaya riwayat pesanan terbuka |
| POST | `/akun/reset` | admin | Pasang PIN baru untuk pelanggan yang lupa PIN |
| GET | `/expenses` | admin | Daftar pengeluaran (terbaru dulu, maks. 1000) |
| POST | `/expenses` | admin | Catat pengeluaran |
| DELETE | `/expenses/:id` | admin | Hapus pengeluaran (`204`) |
| GET | `/stok` | admin | Daftar bahan toko |
| PUT | `/stok` | admin | Simpan seluruh daftar bahan toko |
| GET | `/perawatan/file-lama` | admin | Jumlah PDF pesanan selesai yang sudah lebih dari 30 hari |
| POST | `/perawatan/file-lama` | admin | Hapus PDF-PDF itu dari Storage |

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
  "jilid": "spiral",
  "sisi": "2",
  "ambilAt": "2026-12-18T10:00:00+07:00",
  "berkas": [{ "nama": "bab1.pdf", "ukuran": 120331, "jumlahHalaman": 12 }]
}
```
- `jenisKertas`: salah satu kunci di `GET /tarif` (`A4`, `Legal`, `Kertas Sertif`).
- `jilid` (opsional, bawaan `none`): `none`, `staples`, atau `spiral`. Harganya dikali `rangkap` dan muncul di `harga.rincian.jilid`.
- `modeWarna` (opsional, bawaan `"auto"`): `"auto"` mengikuti analisis warna AI per halaman (campuran hitam putih dan berwarna), `"bw"` menghitung semua halaman sebagai hitam putih. Hasil analisis AI tetap disimpan. Pesanan memakai migrasi 007; tanpa migrasi, kirim `auto` (tidak ada kolom yang ditulis).
- `sisi` (opsional, bawaan `"1"`): `"1"` satu sisi, `"2"` bolak-balik. Nilainya disimpan untuk toko, **belum memengaruhi harga**.
- `ambilAt` (opsional): waktu ambil format ISO 8601 dengan zona. Harus di masa depan, maksimal 7 hari dari sekarang, dan jamnya (WIB) di antara jam buka dan tutup toko; selain itu `400`.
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
  "jilid": "none",
  "sisi": "1",
  "ambilAt": null,
  "metodeBayar": null,
  "buktiAt": null,
  "tahap": null,
  "alasanTolak": null,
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
- `modeWarna` (`auto`/`bw`) ada di setiap pesanan. `harga.perBerkas` (bila ada) berisi `[{ idx, nama, halaman, bw, warna: { kelas: jumlah }, harga }]`: harga cetak + laminating tiap berkas **sebelum pembulatan**; jilid dihitung per pesanan sehingga tidak ada di daftar ini. Total pesanan tetap `harga.estimasi` (pembulatan sekali di akhir). Pesanan lama bernilai `null`.
- `harga` bernilai `null` selama analisis belum `siap`. `rincian.jilid` hanya ada bila pesanan memakai jilid.
- `tahap` diatur admin: `dikonfirmasi`, `dicetak`, `siap`, atau `ditolak` (`null` = belum diproses). Untuk `ditolak`, alasan dari catatan admin muncul di `alasanTolak` dan bisa dibaca pelanggan.
- `metodeBayar` (`qris`/`ewallet`/`bank`) dan `buktiAt` terisi setelah pelanggan mengirim bukti bayar.
- `berkas[].saran` (opsional) berisi saran kualitas dari AI untuk berkas itu, mis. teks terlalu kecil atau halaman kosong.
- `berkas[].halaman` dan `ringkasanHalaman` hanya ada di detail (`GET /orders/:code` dan respons `POST`), tidak di daftar.
- `catatanAdmin` hanya muncul untuk admin. Untuk admin, tiap halaman juga memuat `confidence` (keyakinan model, 0–1) dan `perluDicek` (`true` bila di bawah `AMBANG_CONFIDENCE`, bawaan 0,6), dan `ringkasanHalaman.perluDicek` berisi jumlahnya.
- `totalHalaman` dan `jumlahHalaman` per berkas diperbarui dengan jumlah halaman sebenarnya hasil analisis.
- Pesanan milik orang lain dijawab `404`, sama seperti kode yang tidak ada.

## PATCH /orders/:code (admin)

```json
{ "status": "selesai", "tahap": "dicetak", "catatanAdmin": "Sudah diambil", "hargaFinal": 11000 }
```
Semua kolom opsional, minimal satu.
- `status`: `belum_selesai` atau `selesai`. `selesaiAt` terisi otomatis saat `selesai` dan kosong lagi saat kembali `belum_selesai`.
- `tahap`: `dikonfirmasi`, `dicetak`, `siap`, `ditolak`, atau `null`. Nilai khusus `"belum_selesai"` (dikirim tombol **Batal selesai** di frontend) membuka kembali pesanan yang sudah `selesai`; tahap sebelumnya tidak berubah.
- Untuk `ditolak`, isi `catatanAdmin` dengan alasannya; teks itu tampil ke pelanggan sebagai `alasanTolak`.

## Bukti bayar

Harga dibayar di luar sistem (QRIS, e-wallet, atau transfer); pelanggan hanya mengirim foto bukti dan admin memeriksanya manual.
1. `POST /orders/:code/bukti-url` (pemilik) membalas `{ "signedUrl": "...", "token": "...", "path": "orders/GM-261215-K7QX/bukti.jpg" }`. Unggah foto JPEG (maks. 5 MB) ke `signedUrl` dengan `PUT`, sama seperti PDF pesanan tetapi ke bucket `bukti-bayar`.
2. `POST /orders/:code/bukti-selesai` (pemilik) dengan `{ "metode": "qris" }` (`qris`, `ewallet`, atau `bank`). Backend memeriksa foto sudah ada, lalu membalas pesanan dengan `metodeBayar` dan `buktiAt` terisi. `400` bila foto belum terunggah atau metode salah.
3. Admin membuka foto lewat `GET /orders/:code/bukti` -> `{ "url": "..." }` (berlaku 5 menit). `404` bila bukti belum dikirim.

Bukti hanya bisa dikirim bila analisis `siap` (`409` jika belum), pesanan belum diberi `tahap`, dan belum `selesai`.

## Akun pelanggan

Akun bersifat opsional. Tanpa akun pelanggan tetap bisa memesan lewat `X-Client-Id`; akun hanya membuat riwayat pesanan bisa dibuka dari perangkat lain.

| Endpoint | Body | Respons |
|---|---|---|
| `POST /akun/daftar` (butuh `X-Client-Id`) | `{ "noWa": "081234567890", "pin": "123456" }` | `201` `{ noWa, clientId }`; `409` bila nomor (atau perangkat ini) sudah punya akun |
| `POST /akun/masuk` | sama | `{ noWa, clientId }`; simpan `clientId` itu sebagai `X-Client-Id` di perangkat. `401` bila nomor atau PIN salah |
| `POST /akun/reset` (admin) | sama (PIN baru) | `{ noWa }`; `404` bila nomor belum punya akun |

- Nomor WA dinormalkan (spasi, `+`, dan `-` dibuang; awalan `62` menjadi `0`). PIN harus tepat 6 angka dan disimpan sebagai hash scrypt.
- Salah PIN 5 kali berturut-turut mengunci akun 15 menit (`429`). Menaruh PIN baru lewat `/akun/reset` membuka kuncinya.
- `/akun/daftar` dan `/akun/masuk` dibatasi 10 percobaan per menit per IP.

## Harga

`GET /harga` (publik):
```json
{
  "tarif": { "A4": { "bw_harga": 1000, "bw_per_lembar": 3, "warna": { "10": 500, "30": 600, "70": 700, "100": 1000 } } },
  "kelas_warna": [10, 30, 70, 100],
  "laminating_per_lembar": 5000,
  "jilid": { "staples": 1000, "spiral": 7000 }
}
```
Harga hitam putih adalah `bw_harga` rupiah untuk setiap `bw_per_lembar` lembar; harga warna per halaman menurut kelasnya. Total pesanan dibulatkan ke atas ke kelipatan Rp1.000 (minimum Rp1.000). `PUT /harga` (admin) menerima bentuk yang sama dan membalas harga yang berlaku. Semua kertas, kelas warna, `laminating_per_lembar`, dan kedua jilid wajib diisi dengan bilangan bulat rupiah (0 sampai 10.000.000); `bw_per_lembar` minimal 1. Angka yang disimpan menimpa `tarif.json`, dan pesanan berikutnya memakainya.

## Pengeluaran (admin)

- `GET /expenses` -> `[{ "id": "uuid", "tanggal": "2026-12-17", "keterangan": "Toner", "jumlah": 150000 }]`, terbaru dulu.
- `POST /expenses` dengan `{ "tanggal": "2026-12-17", "keterangan": "Toner", "jumlah": 150000 }` -> `201` baris yang tersimpan. `tanggal` berformat `YYYY-MM-DD`, `keterangan` maks. 200 karakter, `jumlah` bilangan bulat rupiah 1 sampai 1.000.000.000.
- `DELETE /expenses/:id` -> `204`.

## Stok (admin)

- `GET /stok` -> `{ "items": [{ "n": "Kertas A4 (rim)", "q": 10, "min": 3 }] }`. `items` bernilai `null` bila stok belum pernah disimpan.
- `PUT /stok` dengan `{ "items": [...] }` menyimpan seluruh daftar (maks. 200 item). `n` nama (maks. 100 karakter), `q` jumlah, `min` batas minimum; keduanya bilangan bulat 0 atau lebih.

## Perawatan (admin)

PDF pesanan yang sudah `selesai` lebih dari 30 hari bisa dihapus untuk menghemat Storage. Pesanan dan hasil analisisnya tetap ada; hanya berkas PDF-nya yang hilang (`uploadSelesai` menjadi `false`).
- `GET /perawatan/file-lama` -> `{ "jumlah": 12, "hari": 30 }`
- `POST /perawatan/file-lama` (body `{}`) -> `{ "terhapus": 12 }`

## Chatbot (POST /chat)

Backend meneruskan pertanyaan ke `POST {AI_URL}/chat` di ai-service (RAG dari folder `ai-service/knowledge`, dijawab Gemini). Kunci Gemini dan `AI_API_KEY` hanya ada di server; frontend cukup memanggil `/api/chat`.

```
POST /api/chat
{ "pesan": "Berapa harga print hitam putih?" }

200 { "jawaban": "Tarif A4 hitam putih mulai Rp334 per halaman. ...", "intent": "tarif", "sumber": ["01_tarif_dan_pembulatan.md"] }
400 { "message": "Pesan tidak boleh kosong." }
429 { "message": "Terlalu banyak pertanyaan. Coba lagi dalam 1 menit." }
503 { "message": "Chatbot sedang tidak tersedia. Silakan hubungi admin toko lewat WhatsApp." }
```

- Chatbot hanya menjawab FAQ. Status pesanan tidak dijawab chatbot; pelanggan memakai menu "Cek pesananku".
- Bila header `X-Client-Id` valid, pertanyaan dan jawaban disimpan di tabel `chat_messages` (maks. 200 pesan terbaru per perangkat, tanpa isi dokumen). Gagal menyimpan tidak menggagalkan jawaban. Tanpa header, pertanyaan tetap dijawab tetapi tidak disimpan. Riwayat hanya bisa dibuka oleh perangkat pemiliknya.
- ai-service menerima satu field `pesan` saja, jadi chatbot tidak punya memori percakapan antar-pertanyaan; riwayat hanya untuk ditampilkan.
- Field `intent`: `tanya_produk_tarif`, `pemesanan_upload`, `cek_status_pesanan`, `keluhan_revisi`, `di_luar_konteks`.
- Tanpa `AI_URL` (mode tiruan) endpoint membalas `503` "Chatbot belum diaktifkan di server ini."
- Pengaturan `.env`: `BATAS_CHAT_PER_MENIT` (bawaan 10), `AI_TIMEOUT_CHAT_MS` (bawaan 20000). Chat tidak diulang otomatis.
- ai-service wajib punya variabel `AI_API_KEY` yang sama dengan `AI_API_KEY` di backend; tanpa itu `/chat` dan `/predict` menjawab `401`.
