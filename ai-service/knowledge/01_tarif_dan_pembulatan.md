# Tarif dan Pembulatan

Versi konfigurasi: `v0-simulasi`. Angka berikut berasal dari tabel tarif layanan dan dapat berubah setelah konfirmasi pemilik toko.

## Ukuran kertas
- A4: hitung hitam-putih Rp1.000 per 3 lembar. Warna per halaman berdasarkan kelas: 10 = Rp500, 30 = Rp600, 70 = Rp700, 100 = Rp1.000.
- Legal: masih berstatus `tarif_simulasi`; angka saat ini sengaja memakai data simulasi yang sama dengan A4 untuk estimasi: hitam-putih Rp1.000 per 3 lembar; warna 10/30/70/100 masing-masing Rp500/Rp600/Rp700/Rp1.000. Kepastian tarif Legal menunggu konfirmasi pemilik toko.
- Kertas Sertif: hitam-putih Rp3.000 per lembar; semua kelas warna 10/30/70/100 juga Rp3.000 per lembar.

## Tambahan, rangkap, dan pembulatan
- Laminating: Rp5.000 per lembar.
- Jilid dan lamanya proses dicatat terpisah dari tarif halaman pada konfigurasi simulasi ini.
- `setengah_halaman`, `klip`, dan metode bayar tidak mengubah harga.
- Total lembar = halaman × rangkap.
- Harga hitam-putih = halaman hitam-putih × harga BW ÷ jumlah lembar per satuan BW.
- Harga warna = jumlah halaman tiap kelas × tarif kelas.
- Harga pesanan = (harga BW + harga warna) × rangkap + laminating × total lembar.
- Pembulatan dilakukan satu kali pada total akhir: ke atas kelipatan Rp1.000, minimum Rp1.000. Gunakan toleransi kecil sebelum pembulatan ke atas agar nilai seperti Rp3.000,0000001 tidak menjadi Rp4.000.
