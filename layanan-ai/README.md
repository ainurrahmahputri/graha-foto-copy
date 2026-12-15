# Layanan AI: baca catatan pelanggan

Fitur AI generatif (Gemini) yang mengubah catatan bebas pelanggan menjadi opsi cetak terstruktur, supaya detail custom tidak perlu dijelaskan berulang lewat WhatsApp.

AI hanya **menyarankan** opsi. Pelanggan tetap memeriksanya, dan harga tetap dihitung backend dari `tarif.json`.

Status: **usulan, mohon dikonfirmasi tim.** Backend belum memanggil layanan ini.

## Endpoint

### `POST /catatan/baca`

Dipanggil dari backend Express, bukan dari frontend. Header: `Authorization: Bearer <CATATAN_API_KEY>`.

```json
{ "idKlien": "3f2b9c1e-7a4d-4e8b-9c2f-1a2b3c4d5e6f", "catatan": "print 2 rangkap, cover dilaminating" }
```

`idKlien` = nilai `X-Client-Id`, dipakai untuk membatasi pemakaian. `catatan` maksimal 500 karakter.

Response `200`:

```json
{
  "status": "berhasil",
  "pesan": "Periksa kembali opsi berikut sebelum mengirim pesanan.",
  "catatan_asli": "print 2 rangkap, cover dilaminating",
  "opsi": {
    "relevan": true, "ukuran_kertas": null, "jumlah_salinan": 2, "mode_warna": null,
    "bolak_balik": null, "laminasi": true, "potong": null,
    "permintaan_lain": ["Laminasi hanya untuk cover"], "perlu_konfirmasi": []
  }
}
```

`null` berarti tidak disebut pelanggan. Catatan di luar urusan cetak menghasilkan `status: "tidak_relevan"` dan `opsi: null`.

Error selalu `{ "message": "..." }`, sama dengan backend:

| Status | Kapan |
|---|---|
| `401` | Kunci salah atau tidak ada |
| `422` | Catatan kosong, lebih dari 500 karakter, atau body tidak sesuai format |
| `429` | Batas pemakaian tercapai |
| `503` | Gemini gagal atau kuotanya habis |

Untuk semua error, pesanan **tetap harus bisa dikirim** dengan opsi yang diisi manual. Timeout yang disarankan di backend: 45 detik.

### `GET /health`

`{ "status": "ok" }`. Dokumentasi interaktif (Swagger) ada di `/docs`.

## Padanan dengan data pesanan backend

| Layanan ini | Backend (`POST /api/orders`) | Catatan |
|---|---|---|
| `jumlah_salinan` | `rangkap` | Backend maksimal 100 |
| `laminasi` | `laminating` | |
| `ukuran_kertas` | `jenisKertas` | **Belum cocok.** AI: A4, F4, A3, lainnya. `tarif.json`: A4, Legal, Kertas Sertif. Form frontend: A4, F4, A3. Perlu keputusan tim |
| `mode_warna`, `bolak_balik`, `potong`, `permintaan_lain` | `catatan` | Belum punya kolom sendiri |

## Menjalankan

```bash
cd layanan-ai
pip install -r requirements.txt
export GEMINI_API_KEY=... CATATAN_API_KEY=...
uvicorn app:app --port 8000
```

Railway: service terpisah, Root Directory `/layanan-ai`, isi variabel dari `.env.example`. Perintah start ada di `Procfile`.

## Hasil uji

`python uji_catatan_ai.py` dengan Gemini asli, 15 Desember 2026: 18 catatan buatan tim, 10 di antaranya pertanyaan di luar konteks.

| Model | Benar | Salah menjawab | Tidak terjawab |
|---|---|---|---|
| gemini-3.6-flash | 16/18 | 0 | 2, kuota gratis habis (20 per hari) |
| **gemini-3.5-flash-lite** (dipakai) | **18/18** | 0 | 0 |

Percobaan pertama Flash-Lite mendapat 16/18 karena server Google penuh (`503`). Setelah ditambah coba ulang otomatis, hasilnya 18/18. Kesepuluh pertanyaan di luar konteks ditolak.

## Keterbatasan

- Uji hanya 18 catatan sintetis, jadi belum mewakili semua catatan pelanggan nyata.
- Di paket gratis Gemini, data yang dikirim dapat dipakai Google untuk mengembangkan produknya. Jangan kirim data pribadi pelanggan.
- Hitungan batas pemakaian ada di memori: jalankan satu worker, dan hitungan kembali ke nol saat restart.
- Sumber: Gemini API (Google), library FastAPI, Pydantic, google-genai.
