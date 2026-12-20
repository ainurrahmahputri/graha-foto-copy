# Data Science: Asal Data dan Hubungan Kelas

Dokumen ini menjelaskan dataset yang dipakai untuk melatih `CustomDualHeadCNN` (estimasi proporsi warna dan kelas tarif per halaman) pada proyek Capstone Asah 2026 Tim A26-CS001, Digitalisasi Jasa Print Graha Media Percetakan. Penjelasan arsitektur model, evaluasi, dan REST API ada di [`ai-service/README.md`](../ai-service/README.md).

---

## 1. Asal Data

Dataset yang dipakai adalah **data sintetis** yang dibuat tim menggunakan **Jupyter Notebook**. Tidak ada dokumen atau data pribadi pelanggan asli yang dipakai untuk melatih model.

Setiap gambar halaman memiliki:

- persentase warna (0-100%) sebagai target regresi,
- kelas tarif (`0`, `10`, `30`, `70`, `100`) sebagai target klasifikasi,
- `id_grup` untuk menandai gambar yang berasal dari induk yang sama,
- kategori sumber (`original`, `synthetic`, `augmented`).

### 1.1 Proses pembuatan data

Data dibuat dalam tiga tahap:

1. **Pembuatan data dasar sintetis.** Halaman dokumen dibuat di Jupyter Notebook dengan tingkat penggunaan warna yang bervariasi, dari halaman hitam putih sampai halaman yang hampir seluruhnya berwarna. Tiap halaman diberi label persentase warna dan kelas tarif.
2. **Perbanyakan data (augmentasi).** Data dasar diperbanyak di Jupyter Notebook agar jumlah dan variasi gambar lebih besar. Hasil perbanyakan memakai `id_grup` yang sama dengan induknya, sehingga induk dan turunannya selalu berada di split yang sama.
3. **Penambahan kasus error scan.** Ditambahkan variasi yang meniru hasil scan: halaman yang aslinya hitam putih bisa terbaca sedikit berwarna, misalnya karena kertas menguning, warna kertas bergeser, atau noise saat dipindai. Tujuannya agar model tidak keliru menganggap dokumen hitam putih hasil scan sebagai dokumen berwarna, yang akan membuat estimasi tarif lebih mahal dari seharusnya. Halaman seperti ini tetap diberi label sesuai kondisi aslinya (hitam putih tetap kelas `0`).

### 1.2 Kategori sumber

Komposisi pada sampel 5.000 gambar yang dipakai untuk eksperimen:

| Sumber      | Jumlah    | Persentase | Keterangan                                                                              |
| ----------- | --------- | ---------- | --------------------------------------------------------------------------------------- |
| `augmented` | 2.635     | 52,70%     | Hasil perbanyakan dari data dasar, termasuk variasi error scan.                         |
| `synthetic` | 2.114     | 42,28%     | Halaman sintetis hasil pembuatan di Jupyter Notebook.                                   |
| `original`  | 251       | 5,02%      | Contoh dasar awal yang dibuat tim, belum melalui perbanyakan. Jumlahnya paling sedikit. |
| **Total**   | **5.000** | **100%**   |                                                                                         |

Karena seluruh data bersifat sintetis, label `original` di sini berarti data dasar awal, **bukan** dokumen asli milik pelanggan.

**Lokasi dataset:** https://drive.google.com/drive/folders/1DbqUI6vAs5aIL2zuzQQwylurK3_kq-zo?usp=sharing

---

## 2. Sampling dan Pembagian Data

Dari 20.000 gambar, notebook mengambil **sampel seimbang 5.000 gambar** (1.000 per kelas tarif). Pengurangan ini keputusan eksperimen yang terkontrol, bukan klaim bahwa 5.000 adalah jumlah optimal. Alasannya:

- **Keterbatasan sumber daya.** Pelatihan memakai GPU Colab, gambar `384 x 384`, batch size 32, dan 20 epoch pada model utama.
- **Penyetaraan lima kelas.** Setiap kelas memiliki jumlah gambar yang sama agar model tidak condong ke kelas yang lebih banyak.
- **Mengurangi dominasi data turunan** sambil mempertahankan proporsi sumber secara relatif.

Pembagian dilakukan **per grup (`id_grup`)**, sehingga gambar dari grup yang sama tidak muncul di split yang berbeda. Ini mencegah kebocoran data antara train, validasi, dan test.

| Kelas tarif | Train     | Validasi | Test    | Total     |
| ----------- | --------- | -------- | ------- | --------- |
| 0           | 700       | 150      | 150     | 1.000     |
| 10          | 700       | 150      | 150     | 1.000     |
| 30          | 700       | 150      | 150     | 1.000     |
| 70          | 700       | 150      | 150     | 1.000     |
| 100         | 700       | 150      | 150     | 1.000     |
| **Total**   | **3.500** | **750**  | **750** | **5.000** |

---

## 3. Hubungan Kelas

### 3.1 Arti kelas tarif

Kelas tarif adalah **kategori tingkat penggunaan warna pada satu halaman**. Angkanya berurutan (ordinal): semakin besar angka, semakin banyak area berwarna dan semakin tinggi kelas tarifnya.

| Kelas tarif | Persentase warna                | Gambaran kasar                   |
| ----------- | ------------------------------- | -------------------------------- |
| `0`         | <= 0,05%                        | Hitam putih / hampir tanpa warna |
| `10`        | > 0,05% sampai 10%              | Warna sedikit                    |
| `30`        | > 10% sampai 30%                | Warna sedang                     |
| `70`        | > 30% sampai 70%                | Warna banyak                     |
| `100`       | > 70%                           | Hampir seluruh halaman berwarna  |

Kelas tarif ditentukan dari persentase warna halaman memakai ambang di atas, yang juga dipakai notebook saat mengubah prediksi persentase menjadi kelas pada uji konsistensi. Hal ini sejalan dengan hasil baseline CV berbasis aturan warna (Chroma > 32) yang mencapai akurasi 100% dan MAE 0,4647% pada data uji: kelas dan persentase warna bukan dua label yang independen, melainkan dua sisi dari informasi yang sama.

### 3.2 Hubungan persentase warna dan kelas pada model

`CustomDualHeadCNN` memakai satu backbone dengan dua head:

| Head       | Keluaran                                          | Hubungan dengan kelas                       |
| ---------- | ------------------------------------------------- | ------------------------------------------- |
| `reg_head` | Persentase warna kontinu 0-100% (sigmoid)         | Dapat dipetakan ke kelas lewat ambang 3.1   |
| `cls_head` | Skor 5 kelas tarif (`0`, `10`, `30`, `70`, `100`) | Kelas dengan probabilitas softmax tertinggi |

Kedua head dilatih bersama, tetapi keluarannya **tidak dipaksa selalu konsisten**. Pada evaluasi 750 gambar test, kelas hasil pemetaan `pred_5block_pct` cocok dengan `pred_5block_cls` pada 587 baris (**78,27%**), dan 163 baris saling bertentangan. Angka ini dihitung langsung dari `notebooks/hasil_evaluasi_test_from_scratch.csv`. Pada layanan, kelas tarif yang dikembalikan adalah hasil `cls_head`.

### 3.3 Keseimbangan kelas

Setiap kelas memiliki jumlah gambar yang sama (1.000 total, 700/150/150 per split). Konsekuensinya:

- akurasi dan macro F1 tidak bias ke satu kelas,
- distribusi ini **tidak mencerminkan** distribusi dokumen nyata. Dokumen sehari-hari kemungkinan didominasi kelas `0` dan `10`.

### 3.4 Kelas dan kasus error scan

Kasus error scan (bagian 1.1 tahap 3) berhubungan paling erat dengan kelas `0` dan `10`. Pada kelas tersebut, sedikit warna palsu dari proses scan sudah cukup untuk menggeser prediksi ke kelas yang lebih mahal. Karena itu label varian error scan mengikuti kondisi asli halaman, bukan warna yang tampak setelah dipindai.

---

## 4. Keterbatasan Data

- Seluruh data bersifat sintetis. Performa pada hasil scan, tata letak, dan printer yang berbeda bisa berbeda dari angka evaluasi.
- Kasus error scan adalah tiruan. Ia belum tentu mewakili semua jenis error pada scanner dan kamera sungguhan, jadi pengujian dengan dokumen hasil scan nyata tetap diperlukan.
- Data `original` hanya 251 gambar (5,02%), dan hanya 38 gambar di test set. Akurasi pada sumber ini 89,47%, lebih rendah dari `augmented` (97,52%) dan `synthetic` (97,73%), tetapi jumlah sampelnya kecil sehingga perlu hati-hati menyimpulkan.
- Sampel 5.000 adalah subset praktis untuk eksperimen awal. Hasil pada data nyata mungkin butuh sampling ulang, penambahan data yang lebih beragam, atau pelatihan ulang.
- Estimasi warna dan kelas tarif hanya panduan awal. Verifikasi akhir tetap dilakukan admin percetakan.

---

## 5. Referensi

- Notebook eksperimen: `notebooks/Eksperimen_model2.ipynb`
- Hasil evaluasi test: `notebooks/hasil_evaluasi_test_from_scratch.csv`
- Grafik perbandingan model: `notebooks/perbandingan_model_from_scratch.png`
- Dokumentasi layanan AI: [`ai-service/README.md`](../ai-service/README.md)
