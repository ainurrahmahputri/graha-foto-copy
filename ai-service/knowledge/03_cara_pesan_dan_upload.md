# Cara Pesan dan Upload

## Format berkas
Layanan analisis mendukung PDF, JPG/JPEG, dan PNG.

## Batas PDF
PDF maksimal 300 halaman. PDF yang melebihi batas ditolak dengan status proses `422` beserta pesan bahwa PDF terlalu panjang.

## Estimasi warna
Setiap halaman PDF atau satu gambar upload diproses untuk menghasilkan:
- persentase warna,
- kelas tarif halaman, dan
- confidence prediksi.

Hasil adalah estimasi model. Backend menghitung keputusan tarif menggunakan kelas hasil model; layanan AI tidak menetapkan harga akhir.

## Kode pesanan dan status
Kode pesanan, unggahan berkas, status pesanan, dan perubahan status dikelola oleh aplikasi web/backend. Untuk mengecek status, pengguna perlu membuka aplikasi web dan masuk ke bagian riwayat atau pelacakan pesanan. Jangan menciptakan kode pesanan atau status yang tidak diberikan sistem.
