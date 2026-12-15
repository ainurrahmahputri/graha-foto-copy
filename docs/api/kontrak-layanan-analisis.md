# Kontrak API Layanan Analisis Warna

Untuk: tim AI (Nabil, Raihan) dan backend (Fenny) · Status: **usulan, mohon dikonfirmasi** · diperbarui 15 Desember 2026 (kelas tarif ditentukan model)

## 1. Pembagian tugas

| Tim AI: layanan Python | Backend: Express |
|---|---|
| Mengunduh PDF dari link yang dikirim backend | Membuat link unduhan sementara (signed URL) dan memanggil layanan |
| Memecah PDF per halaman, menghitung **persentase warna** dan menentukan **kelas tarif** tiap halaman | Menjalankan analisis di latar belakang, status `dihitung`, polling dari frontend |
| Mengembalikan hasil sesuai format di bawah | Menghitung harga dari **kelas tarif yang dikirim model**, menyimpan hasil per halaman |
| Deploy layanan (Railway, service terpisah) | Menangani timeout, kegagalan, dan percobaan ulang |

Layanan Python **tidak perlu key Supabase**: file diambil dari link yang dikirim backend (berlaku 10 menit).
**Kelas tarif ditentukan oleh model.** Backend tidak mengoreksi kelas; backend hanya memastikan nilainya valid (0/10/30/70/100) lalu mengalikannya dengan harga per kelas di `tarif.json`. Karena itu batas kelas di model harus sesuai aturan toko (lihat bagian 3).

## 2. Endpoint

### `POST /analisis`

Header: `Authorization: Bearer <ANALISIS_API_KEY>` (kunci rahasia bersama, disimpan di `.env` kedua pihak). Tanpa kunci yang benar: `401`.

Request:
```json
{
  "fileUrl": "https://xxxx.supabase.co/storage/v1/object/sign/order-files/orders/GM-261215-XU2P/0.pdf?token=...",
  "ref": "GM-261215-XU2P/0"
}
```
- `fileUrl`: unduh dengan HTTP GET biasa.
- `ref`: hanya untuk log, tidak perlu diproses.

Response `200`:
```json
{
  "jumlahHalaman": 3,
  "halaman": [
    { "no": 1, "persenWarna": 0.0,  "kelasWarna": 0 },
    { "no": 2, "persenWarna": 8.53, "kelasWarna": 10 },
    { "no": 3, "persenWarna": 52.1, "kelasWarna": 70 }
  ],
  "versiModel": "baseline-piksel-1.0",
  "durasiMs": 840
}
```
Aturan:
- `halaman` berisi **semua** halaman, urut dari `no` 1 sampai `jumlahHalaman`, tanpa ada yang terlewat.
- `persenWarna`: angka 0–100, maksimal 2 desimal. Disimpan agar admin bisa melihat seberapa berwarna tiap halaman.
- `kelasWarna`: **wajib**, salah satu dari `0` (hitam putih), `10`, `30`, `70`, `100`. Inilah yang dipakai untuk harga.
- Bila ada halaman dengan `kelasWarna` atau `persenWarna` tidak valid, seluruh analisis berkas ditandai `gagal` (lebih baik daripada harga yang salah).
- `versiModel`: nama atau versi metode, supaya hasil bisa ditelusuri saat model diganti.

Error (body selalu `{ "message": "..." }`):

| Status | Kapan |
|---|---|
| `400` / `422` | Body tidak sesuai format (FastAPI otomatis memakai `422`) |
| `401` | Kunci salah atau tidak ada |
| `422` | File tidak bisa dibuka sebagai PDF (rusak, terkunci password), atau lebih dari 300 halaman |
| `502` | Gagal mengunduh `fileUrl` |
| `500` | Error lain di layanan |

### `GET /health`

Response `200`: `{ "status": "ok", "versiModel": "baseline-piksel-1.0" }`. Dipakai backend dan Railway untuk mengecek layanan hidup.

## 3. Definisi `persenWarna` dan `kelasWarna`

Sama dengan definisi label dataset (`konfigurasi_kelas.json`):
- Halaman dirender pada **100 DPI**.
- Piksel dianggap **berwarna** bila `max(R,G,B) - min(R,G,B) > 25`.
- `persenWarna` = jumlah piksel berwarna / jumlah semua piksel × 100.

Bila model ML/DL dipakai, `persenWarna` tetap dalam satuan yang sama (persen luas berwarna).

**Batas kelas** (saat ini, dari `konfigurasi_kelas.json`):

| Persen warna | Kelas |
|---|---|
| < 0,2% | 0 (hitam putih) |
| 0,2–10% | 10 |
| > 10–45% | 30 |
| > 45–70% | 70 |
| > 70% | 100 |

> ⚠️ Belum final: label dataset memakai batas **30%** (bukan 45%) antara kelas 30 dan 70. Pakai batas yang dikonfirmasi pemilik toko, dan pastikan kelas selalu konsisten dengan persen yang dikirim. Pada uji 15 Des, halaman 9,90%, 9,62%, dan 9,69% diberi kelas 30, padahal masih di bawah batas 10%.

## 4. Batas dan kinerja

- File: PDF maksimal 10 MB, maksimal 300 halaman.
- Target: **≤ 60 detik per berkas**. Lewat dari itu backend menandai analisis `gagal`.
- Backend memanggil satu berkas per request. Pesanan dengan beberapa berkas dipanggil berurutan.

## 5. Contoh baseline (FastAPI)

Titik awal yang sudah sesuai kontrak; silakan diganti modelnya.

Sudah diuji pada 10 PDF dataset (2 per kelas, 0–98,7% warna): hasilnya **sama persis dengan `persen_warna_true` di `label_halaman.csv`** (selisih 0,00 poin), sekitar 0,5 detik per halaman.

```python
# pip install fastapi uvicorn pymupdf numpy httpx
import os, time
import httpx, numpy as np, pymupdf
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

app = FastAPI()
KUNCI = os.environ["ANALISIS_API_KEY"]
VERSI = "baseline-piksel-1.0"

class Permintaan(BaseModel):
    fileUrl: str
    ref: str | None = None

def persen_warna(page: pymupdf.Page) -> float:
    pix = page.get_pixmap(dpi=100, colorspace=pymupdf.csRGB, alpha=False)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3).astype(np.int16)
    berwarna = (img.max(axis=2) - img.min(axis=2)) > 25
    return round(float(berwarna.mean() * 100), 2)

# Batas kelas: SESUAIKAN dengan keputusan pemilik toko (lihat bagian 3)
BATAS_KELAS = [(10, 10), (45, 30), (70, 70), (100, 100)]

def kelas_tarif(persen: float) -> int:
    if persen < 0.2:
        return 0
    return next(k for batas, k in BATAS_KELAS if persen <= batas)

@app.get("/health")
def health():
    return {"status": "ok", "versiModel": VERSI}

@app.post("/analisis")
def analisis(req: Permintaan, authorization: str = Header(default="")):
    if authorization != f"Bearer {KUNCI}":
        raise HTTPException(401, "Kunci tidak valid.")
    mulai = time.monotonic()
    try:
        r = httpx.get(req.fileUrl, timeout=30)
        r.raise_for_status()
    except httpx.HTTPError:
        raise HTTPException(502, "Gagal mengunduh berkas.")
    try:
        doc = pymupdf.open(stream=r.content, filetype="pdf")
    except Exception:
        raise HTTPException(422, "Berkas bukan PDF yang valid.")
    if doc.needs_pass:
        raise HTTPException(422, "PDF terkunci password.")
    if doc.page_count > 300:
        raise HTTPException(422, "PDF lebih dari 300 halaman.")
    halaman = []
    for i, p in enumerate(doc):
        persen = persen_warna(p)
        halaman.append({"no": i + 1, "persenWarna": persen, "kelasWarna": kelas_tarif(persen)})
    return {"jumlahHalaman": doc.page_count, "halaman": halaman,
            "versiModel": VERSI, "durasiMs": int((time.monotonic() - mulai) * 1000)}
```
FastAPI mengembalikan error sebagai `{ "detail": ... }`; backend akan membaca `message` maupun `detail`.

Jalankan lokal: `ANALISIS_API_KEY=rahasia-uji uvicorn main:app --port 8000`.

## 6. Yang dibutuhkan backend dari tim AI

- [ ] Konfirmasi atau usulan perubahan kontrak ini
- [ ] Alamat layanan: lokal (mis. `http://localhost:8000`) dan Railway
- [ ] `ANALISIS_API_KEY` yang disepakati (kirim lewat pesan pribadi)
- [ ] Contoh response asli untuk 2–3 PDF dari dataset, untuk dicocokkan dengan label
- [ ] Rata-rata waktu analisis per halaman
- [ ] Perkiraan tanggal layanan siap diuji bersama
- [ ] Batas kelas yang dipakai model, sesuai keputusan pemilik toko (45% atau 30%), dan perbaikan kelas yang tidak konsisten dengan persen (halaman 9,90%/9,62%/9,69% -> kelas 30)

Sampai layanan siap, backend memakai analisis tiruan dengan format yang sama, jadi kedua pihak bisa bekerja paralel.
