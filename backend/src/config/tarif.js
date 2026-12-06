/*
  Konfigurasi tarif dan batas kelas warna.
  - tarif.json            : tarif per jenis kertas, laminating, pembulatan (dari UMKM, dipegang tim Data Science)
  - konfigurasi_kelas.json: batas persentase tiap kelas warna (dipakai bersama tim AI)
  Keduanya divalidasi saat server start. Kalau ada yang rusak, server berhenti dengan daftar masalahnya.
*/
import { readFileSync } from "node:fs";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export class KonfigurasiError extends Error {
  constructor(file, masalah) {
    super(`Konfigurasi ${file} tidak valid:\n- ${masalah.join("\n- ")}`);
    this.name = "KonfigurasiError";
    this.masalah = masalah;
  }
}

export function validasiTarif(t) {
  const m = [];
  if (!t || typeof t !== "object") return ["isi file bukan objek JSON"];

  const kelas = t.kelas_warna;
  if (!Array.isArray(kelas) || kelas.length === 0 || !kelas.every((k) => isNum(k) && k > 0 && k <= 100)) {
    m.push("kelas_warna harus berupa daftar angka 1-100, mis. [10, 30, 70, 100]");
  } else {
    if (kelas.some((k, i) => i > 0 && k <= kelas[i - 1])) m.push("kelas_warna harus urut naik tanpa duplikat");
    if (kelas[kelas.length - 1] !== 100) m.push("kelas_warna terakhir harus 100");
  }

  const kertas = t.tarif && typeof t.tarif === "object" ? Object.entries(t.tarif) : [];
  if (kertas.length === 0) m.push("tarif harus berisi minimal satu jenis kertas");
  for (const [nama, k] of kertas) {
    if (!isNum(k?.bw_harga) || k.bw_harga < 0) m.push(`tarif.${nama}.bw_harga harus angka >= 0`);
    if (!Number.isInteger(k?.bw_per_lembar) || k.bw_per_lembar < 1) m.push(`tarif.${nama}.bw_per_lembar harus bilangan bulat >= 1`);
    if (Array.isArray(kelas)) {
      for (const c of kelas) {
        const h = k?.warna?.[String(c)];
        if (!isNum(h) || h < 0) m.push(`tarif.${nama}.warna."${c}" harus angka >= 0`);
      }
    }
  }

  if (t.tarif_simulasi !== undefined) {
    if (!Array.isArray(t.tarif_simulasi)) m.push("tarif_simulasi harus berupa daftar nama kertas");
    else for (const n of t.tarif_simulasi) if (!t.tarif?.[n]) m.push(`tarif_simulasi menyebut "${n}" yang tidak ada di tarif`);
  }

  if (!isNum(t.laminating_per_lembar) || t.laminating_per_lembar < 0) m.push("laminating_per_lembar harus angka >= 0");

  const p = t.pembulatan;
  if (!p || !isNum(p.kelipatan) || p.kelipatan <= 0) m.push("pembulatan.kelipatan harus angka > 0");
  if (p?.arah !== "ke atas") m.push('pembulatan.arah harus "ke atas"');
  if (!isNum(p?.minimum) || p.minimum < 0) m.push("pembulatan.minimum harus angka >= 0");

  return m;
}

export function validasiKelas(k, kelasTarif) {
  const m = [];
  if (!k || typeof k !== "object") return ["isi file bukan objek JSON"];
  if (!Array.isArray(k.kelas) || k.kelas[0] !== 0) m.push("kelas harus diawali 0 (halaman B/W), mis. [0, 10, 30, 70, 100]");

  const warna = Array.isArray(k.kelas) ? k.kelas.filter((c) => c !== 0) : [];
  if (Array.isArray(kelasTarif) && warna.join() !== kelasTarif.join()) {
    m.push(`kelas warna (${warna.join(", ")}) tidak sama dengan kelas_warna di tarif.json (${kelasTarif.join(", ")})`);
  }

  let sebelumnya = 0;
  for (const c of warna) {
    const bawah = k.batas_bawah?.[String(c)], atas = k.batas_atas?.[String(c)];
    if (!isNum(bawah) || !isNum(atas)) { m.push(`batas_bawah/batas_atas untuk kelas ${c} belum ada`); continue; }
    if (bawah >= atas) m.push(`batas kelas ${c}: batas_bawah (${bawah}) harus lebih kecil dari batas_atas (${atas})`);
    if (bawah !== sebelumnya) m.push(`batas kelas ${c} harus mulai dari ${sebelumnya} supaya tidak ada celah atau tumpang tindih`);
    sebelumnya = atas;
  }
  if (warna.length && sebelumnya !== 100) m.push("batas_atas kelas terakhir harus 100");
  if (!isNum(k.eps_nol) || k.eps_nol < 0) m.push("eps_nol harus angka >= 0");

  return m;
}

function baca(file) {
  const url = new URL(file, import.meta.url);
  let raw;
  try { raw = readFileSync(url, "utf8"); }
  catch { throw new KonfigurasiError(file, ["file tidak ditemukan di src/config/"]); }
  try { return JSON.parse(raw); }
  catch (e) { throw new KonfigurasiError(file, [`JSON tidak bisa dibaca (${e.message})`]); }
}

const deepFreeze = (o) => {
  Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v));
  return Object.freeze(o);
};

export function muatKonfigurasi() {
  const tarif = baca("./tarif.json");
  const mt = validasiTarif(tarif);
  if (mt.length) throw new KonfigurasiError("tarif.json", mt);

  const kelas = baca("./konfigurasi_kelas.json");
  const mk = validasiKelas(kelas, tarif.kelas_warna);
  if (mk.length) throw new KonfigurasiError("konfigurasi_kelas.json", mk);

  return { tarif: deepFreeze(tarif), kelas: deepFreeze(kelas) };
}

// Dimuat sekali saat server start.
export const { tarif, kelas } = muatKonfigurasi();
