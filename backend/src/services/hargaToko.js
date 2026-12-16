/*
  Harga yang dipakai toko. Dasarnya tarif.json (dari dataset tim), lalu ditimpa oleh angka yang
  diubah admin di dashboard (tabel harga_toko). Jilid tidak ada di dataset, jadi hanya ada di sini.
*/
import { tarif as dasar } from "../config/tarif.js";
import { ValidasiError } from "../utils/errors.js";

export const JILID_BAWAAN = Object.freeze({ staples: 1000, spiral: 7000 });

export function gabungTarif(simpan) {
  const t = structuredClone(dasar);
  t.jilid = { ...JILID_BAWAAN };
  if (!simpan) return t;
  for (const [nama, k] of Object.entries(t.tarif)) {
    const s = simpan.tarif?.[nama];
    if (s) Object.assign(k, { bw_harga: s.bw_harga, bw_per_lembar: s.bw_per_lembar, warna: { ...k.warna, ...s.warna } });
  }
  t.laminating_per_lembar = simpan.laminating_per_lembar ?? t.laminating_per_lembar;
  t.jilid = { ...t.jilid, ...simpan.jilid };
  t.versi = `${dasar.versi}+toko`;
  t.tarif_simulasi = [];
  return t;
}

export const tarifToko = async (repo) => gabungTarif(await repo.getHargaToko());

export function validasiHarga(body) {
  const uang = (v, nama) => {
    if (!Number.isInteger(v) || v < 0 || v > 10_000_000) throw new ValidasiError(`${nama} harus angka rupiah (0 atau lebih).`);
    return v;
  };
  const h = { tarif: {}, jilid: {} };
  for (const [nama, k] of Object.entries(dasar.tarif)) {
    const b = body?.tarif?.[nama];
    if (!b) throw new ValidasiError(`Harga kertas ${nama} belum diisi.`);
    if (!Number.isInteger(b.bw_per_lembar) || b.bw_per_lembar < 1 || b.bw_per_lembar > 1000) throw new ValidasiError(`${nama}: jumlah lembar harus minimal 1.`);
    h.tarif[nama] = { bw_harga: uang(b.bw_harga, `${nama} hitam putih`), bw_per_lembar: b.bw_per_lembar, warna: {} };
    for (const c of Object.keys(k.warna)) h.tarif[nama].warna[c] = uang(b.warna?.[c], `${nama} warna ${c}%`);
  }
  h.laminating_per_lembar = uang(body.laminating_per_lembar, "Laminating");
  for (const j of Object.keys(JILID_BAWAAN)) h.jilid[j] = uang(body.jilid?.[j], `Jilid ${j}`);
  return h;
}
