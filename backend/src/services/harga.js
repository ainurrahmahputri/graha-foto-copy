/*
  Perhitungan estimasi harga cetak. Fungsi murni: tidak menyentuh database atau jaringan,
  sehingga mudah diuji dan bisa dipakai ulang (endpoint pesanan, pratinjau, evaluasi).

  Aturan (dari tarif.json):
    total_lembar  = total_halaman x rangkap
    harga_bw      = halaman_bw x bw_harga / bw_per_lembar
    harga_warna   = jumlah (halaman tiap kelas x tarif kelas tsb)
    harga_mentah  = (harga_bw + harga_warna) x rangkap + laminating x total_lembar
    harga_estimasi= pembulatan sekali di akhir: ke atas, kelipatan 1.000, minimum 1.000
*/
import { tarif as tarifBawaan, kelas as kelasBawaan } from "../config/tarif.js";

// Toleransi sebelum ceil supaya 3000.0000001 (sisa pembagian 1000/3) tidak jadi 4000.
const TOLERANSI = 1e-6;

export class HargaError extends Error {
  constructor(message) {
    super(message);
    this.name = "HargaError";
    this.status = 400;
  }
}

const bulatNonNegatif = (v) => Number.isInteger(v) && v >= 0;

/**
 * @param {object} input
 * @param {string} input.jenisKertas   nama kertas sesuai tarif.json, mis. "A4"
 * @param {number} input.halamanBw     jumlah halaman hitam putih
 * @param {object} input.halamanWarna  jumlah halaman per kelas warna, mis. { 10: 2, 70: 1 }
 * @param {number} input.rangkap       jumlah salinan (>= 1)
 * @param {boolean} input.laminating
 * @param {object} [cfg]               tarif lain (untuk pengujian), default tarif.json
 */
export function hitungHarga(input, cfg = tarifBawaan) {
  const { jenisKertas, halamanBw = 0, halamanWarna = {}, rangkap = 1, laminating = false, jilid = "none" } = input ?? {};

  const kertas = cfg.tarif[jenisKertas];
  if (!kertas) {
    throw new HargaError(`Jenis kertas "${jenisKertas}" tidak tersedia. Pilihan: ${Object.keys(cfg.tarif).join(", ")}.`);
  }
  if (!bulatNonNegatif(halamanBw)) throw new HargaError("Jumlah halaman hitam putih harus bilangan bulat >= 0.");
  if (!halamanWarna || typeof halamanWarna !== "object") throw new HargaError("Format halaman warna tidak valid.");
  for (const [k, n] of Object.entries(halamanWarna)) {
    if (!(k in kertas.warna)) throw new HargaError(`Kelas warna ${k}% tidak dikenal. Pilihan: ${cfg.kelas_warna.join(", ")}.`);
    if (!bulatNonNegatif(n)) throw new HargaError(`Jumlah halaman kelas ${k}% harus bilangan bulat >= 0.`);
  }
  if (!Number.isInteger(rangkap) || rangkap < 1) throw new HargaError("Jumlah rangkap harus bilangan bulat >= 1.");
  if (typeof laminating !== "boolean") throw new HargaError("Pilihan laminating harus true atau false.");

  const jumlahWarna = Object.values(halamanWarna).reduce((a, n) => a + n, 0);
  const totalHalaman = halamanBw + jumlahWarna;
  if (totalHalaman < 1) throw new HargaError("Pesanan minimal berisi 1 halaman.");

  const totalLembar = totalHalaman * rangkap;
  const hargaBw = (halamanBw * kertas.bw_harga) / kertas.bw_per_lembar;
  const hargaWarna = Object.entries(halamanWarna).reduce((a, [k, n]) => a + n * kertas.warna[k], 0);
  const hargaLaminating = laminating ? cfg.laminating_per_lembar * totalLembar : 0;
  const hargaJilid = (cfg.jilid?.[jilid] ?? 0) * rangkap; // per salinan
  const hargaMentah = (hargaBw + hargaWarna) * rangkap + hargaLaminating + hargaJilid;

  const { kelipatan, minimum } = cfg.pembulatan;
  const hargaEstimasi = Math.max(minimum, Math.ceil(hargaMentah / kelipatan - TOLERANSI) * kelipatan);

  return {
    jenisKertas,
    totalHalaman,
    totalLembar,
    rincian: {
      cetakBw: hargaBw * rangkap,
      cetakWarna: hargaWarna * rangkap,
      laminating: hargaLaminating,
      ...(hargaJilid ? { jilid: hargaJilid } : {}),
    },
    hargaMentah,
    hargaEstimasi,
    tarifSimulasi: (cfg.tarif_simulasi ?? []).includes(jenisKertas),
    versiTarif: cfg.versi,
  };
}

/**
 * Mengubah persentase warna satu halaman menjadi kelas tarif (0 = hitam putih).
 * Memakai konfigurasi_kelas.json: di bawah eps_nol -> 0, selain itu kelas pertama
 * yang batas_atas-nya >= persen (batas bawah eksklusif, batas atas inklusif).
 */
export function kelasDariPersen(persen, cfgKelas = kelasBawaan) {
  if (typeof persen !== "number" || !Number.isFinite(persen) || persen < 0 || persen > 100) {
    throw new HargaError("Persentase warna harus angka 0-100.");
  }
  if (persen < cfgKelas.eps_nol) return 0;
  for (const c of cfgKelas.kelas) {
    if (c !== 0 && persen <= cfgKelas.batas_atas[String(c)]) return c;
  }
  return cfgKelas.kelas[cfgKelas.kelas.length - 1];
}

/** Menghitung jumlah halaman per kelas dari daftar persentase per halaman (hasil analisis). */
export function ringkasHalaman(daftarPersen, cfgKelas = kelasBawaan) {
  let halamanBw = 0;
  const halamanWarna = {};
  for (const p of daftarPersen) {
    const k = kelasDariPersen(p, cfgKelas);
    if (k === 0) halamanBw++;
    else halamanWarna[k] = (halamanWarna[k] ?? 0) + 1;
  }
  return { halamanBw, halamanWarna };
}
