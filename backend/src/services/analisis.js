/*
  Analisis warna TIRUAN, dipakai sampai layanan Python siap (Tahap 7, pencegahan risiko R4).
  Menghasilkan persentase warna per halaman secara deterministik dari path berkas:
  berkas yang sama selalu memberi hasil yang sama, sekitar 60% halaman hitam putih.
  JANGAN dipakai untuk demo harga ke UMKM; hasilnya bukan analisis isi PDF.
*/
import { createHash } from "node:crypto";

export function analisisTiruan({ storagePath, jumlahHalaman }) {
  const hasil = [];
  for (let no = 1; no <= jumlahHalaman; no++) {
    const h = createHash("sha256").update(`${storagePath}#${no}`).digest();
    const r1 = h.readUInt32BE(0) / 0xffffffff;
    const r2 = h.readUInt32BE(4) / 0xffffffff;
    const persenWarna = r1 < 0.6 ? 0 : Math.round((0.5 + r2 * 99.5) * 100) / 100;
    hasil.push({ noHalaman: no, persenWarna });
  }
  return hasil;
}
