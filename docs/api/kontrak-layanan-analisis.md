# Kontrak API Layanan Analisis Warna

Untuk: tim AI (Nabil, Raihan) dan backend (Fenny) · Diperbarui 16 Desember 2026 · Berlaku untuk folder `ai-service/`

Versi sebelumnya (usulan `POST /analisis` dengan `fileUrl`) **tidak dipakai lagi**. Backend menyesuaikan dengan API `ai-service` yang sudah jadi.

## 1. Pembagian tugas

| Tim AI: `ai-service` | Backend: `backend/` |
|---|---|
| Menerima PDF, memecah per halaman, menentukan **persen warna**, **kelas tarif**, dan **confidence** tiap halaman | Mengunduh PDF dari Supabase Storage dan mengirimnya ke `ai-service` |
| Deploy di Railway sebagai service terpisah | Antrian di latar belakang, status `dihitung`, polling dari frontend |
| | Percobaan ulang bila layanan sibuk, batas waktu, pemulihan setelah restart |
| | Memvalidasi hasil, menyimpan per halaman, menghitung **harga dari kelas tarif model** dan `tarif.json` |

Kelas tarif ditentukan model; backend tidak mengoreksinya. Harga **tidak** dihitung di `ai-service`.

## 2. Cara backend memanggil `ai-service`

```
POST {AI_URL}/predict
Content-Type: multipart/form-data   (field "file", nama "berkas.pdf")
Authorization: Bearer {AI_API_KEY}  (dikirim bila AI_API_KEY diisi di backend)
```

Respons `200` yang dibaca backend (format `ai-service` sekarang):
```json
{
  "nama_file": "berkas.pdf",
  "total_halaman": 3,
  "rincian": [
    { "halaman": 1, "persen_warna": 0.0,  "kelas_tarif": 0,  "confidence": 0.98 },
    { "halaman": 2, "persen_warna": 8.5,  "kelas_tarif": 10, "confidence": 0.95 },
    { "halaman": 3, "persen_warna": 52.1, "kelas_tarif": 70, "confidence": 0.41 }
  ]
}
```

Aturan yang diperiksa backend (bila dilanggar, pesanan ditandai `gagal`, bukan diberi harga yang salah):
- `total_halaman` bilangan bulat ≥ 1 dan ≤ 300; `rincian` berisi tepat `total_halaman` item, halaman 1..N masing-masing satu kali.
- `persen_warna` angka 0–100; `kelas_tarif` salah satu dari 0, 10, 30, 70, 100; `confidence` (opsional) angka 0–1.
- `total_halaman` dianggap jumlah halaman sebenarnya (menggantikan angka yang diisi pelanggan).

Error yang dikenali (`{ "detail": "..." }` dari FastAPI):

| Status | Arti bagi backend | Dicoba ulang? |
|---|---|---|
| `400`, `413`, `415`, `422` | Berkas ditolak (rusak, terkunci, format salah) -> pelanggan diminta unggah ulang | Tidak |
| `401`, `403` | Kunci akses ditolak -> periksa `AI_API_KEY` | Tidak |
| `404` | Alamat salah -> periksa `AI_URL` | Tidak |
| `408`, `429`, `5xx`, putus, timeout | Gangguan sementara | Ya, sampai `AI_MAKS_PERCOBAAN` (bawaan 3) dengan jeda 1 dan 3 detik |

Batas waktu per percobaan: `AI_TIMEOUT_MS` (bawaan 90 detik per berkas).

Cek kesehatan: backend memanggil `GET {AI_URL}/` dan membaca `model` (dipakai `GET /api/health/ai`).

Format kontrak lama (`jumlahHalaman`, `halaman: [{ no, persenWarna, kelasWarna }]`) juga masih diterima, jadi kedua format aman.

## 3. Permintaan perbaikan untuk `ai-service`

1. **Kunci akses (penting).** Saat ini siapa pun yang tahu alamatnya bisa memakai layanan model (CORS `*`, tanpa kunci), sehingga kuota/biaya Railway bisa habis oleh orang lain. Backend sudah mengirim `Authorization: Bearer <AI_API_KEY>`; tinggal diperiksa di `ai-service`, contoh:
   ```python
   import os, secrets
   from fastapi import Header, HTTPException

   def periksa_kunci(authorization: str = Header(default="")):
       kunci = os.environ.get("AI_API_KEY", "")
       if not kunci or not secrets.compare_digest(authorization, f"Bearer {kunci}"):
           raise HTTPException(401, "Kunci tidak valid.")

   # @app.post("/predict", dependencies=[Depends(periksa_kunci)])
   ```
2. **Batas halaman.** Tolak PDF lebih dari 300 halaman dengan `422` sebelum diproses, supaya layanan tidak kehabisan memori. Backend juga menolak hasil di atas 300 halaman.
3. **Kelas konsisten dengan persen.** Pada `hasil_evaluasi_test.csv` (750 halaman), kelas dari kepala klasifikasi sesuai dengan persen dari kepala regresi hanya pada **81,6%** halaman (138 halaman bertentangan, mis. 9,90% -> kelas 30). Harga memakai kelas, jadi pertentangan ini terlihat janggal bagi admin. Pertimbangkan menurunkan kelas dari persen, atau melatih keduanya agar konsisten.
4. **Batas kelas.** Model dilatih dengan batas 10/30/70/100 (dataset baru). `backend/src/config/konfigurasi_kelas.json` masih 10/45/70/100 (hanya dipakai analisis tiruan). Mohon konfirmasi batas akhir ke pemilik toko.

## 4. Menjalankan bersama di laptop

```bash
# terminal 1: layanan model
cd ai-service && uvicorn app.main:app --port 8000
# terminal 2: backend (backend/.env: AI_URL=http://localhost:8000)
cd backend && npm run dev
# terminal 3: uji seluruh alur ke Supabase + model
cd backend && npm run uji:upload
```

Tanpa `AI_URL`, backend memakai analisis **tiruan** (bukan isi PDF), cocok untuk mengembangkan frontend.
