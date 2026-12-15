# Endpoint Backend (versi baru)

Dokumen ini menggantikan bagian pesanan di `docs/API.md` (yang masih memakai model harga lama).
Base URL: `http://localhost:3000/api` (lokal) atau alamat Railway. Semua body dan respons JSON.
Error selalu berbentuk `{ "message": "teks yang boleh ditampilkan ke pengguna" }`.

## Identitas pemanggil

| Peran | Header |
|---|---|
| Pelanggan (tanpa akun) | `X-Client-Id: <UUID>`; buat sekali di browser dengan `crypto.randomUUID()` lalu simpan di localStorage |
| Admin (sementara, sampai login JWT di Tahap 8) | `Authorization: Bearer <ADMIN_API_KEY>` |

## Ringkasan

| Method | Path | Akses | Keterangan |
|---|---|---|---|
| GET | `/health` | publik | Server hidup |
| GET | `/health/db` | publik | Koneksi Supabase (503 bila belum siap) |
| GET | `/tarif` | publik | Daftar tarif dan batas kelas warna |
| POST | `/orders` | pelanggan | Buat pesanan |
| GET | `/orders/mine` | pelanggan | Pesanan milik `X-Client-Id`, terbaru dulu (maks. 50) |
| GET | `/orders/:code` | pemilik / admin | Detail pesanan + hasil analisis per halaman |
| GET | `/orders` | admin | Semua pesanan, `?status=belum_selesai\|selesai&limit=50&offset=0` |
| PATCH | `/orders/:code` | admin | Ubah `status`, `catatanAdmin`, `hargaFinal` |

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
- Respons `201` berisi pesanan (format di bawah). Status `400` untuk input salah, `413` untuk file terlalu besar.

> Tahap 5: analisis warna masih **tiruan** dan langsung selesai saat pesanan dibuat. Mulai Tahap 6–7, pesanan dibuat dengan `statusAnalisis: "menunggu_upload"`, frontend mengunggah PDF lewat signed URL, lalu memantau status dengan polling.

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
- `catatanAdmin` hanya muncul untuk admin.
- Pesanan milik orang lain dijawab `404`, sama seperti kode yang tidak ada.

## PATCH /orders/:code (admin)

```json
{ "status": "selesai", "catatanAdmin": "Sudah diambil", "hargaFinal": 11000 }
```
Semua kolom opsional, minimal satu. `selesaiAt` terisi otomatis saat status `selesai` dan kosong lagi saat kembali `belum_selesai`.
