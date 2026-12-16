/* Jam ambil pilihan pelanggan: harus di masa depan, maksimal 7 hari, dan di dalam jam buka toko (WIB). */
import { ValidasiError } from "../utils/errors.js";
import { TOKO_BAWAAN, jamWIB } from "./toko.js";

export async function validasiAmbil(repo, nilai, sekarang = new Date()) {
  if (nilai === undefined || nilai === null) return null;
  const t = typeof nilai === "string" ? new Date(nilai) : null;
  if (!t || Number.isNaN(t.getTime())) throw new ValidasiError("Jam ambil tidak valid.");
  if (t <= sekarang) throw new ValidasiError("Jam ambil sudah lewat. Pilih jam lain.");
  if (t - sekarang > 7 * 864e5) throw new ValidasiError("Jam ambil maksimal 7 hari dari sekarang.");
  const toko = { ...TOKO_BAWAAN, ...((await repo.getShopConfig()) ?? {}) };
  const j = jamWIB(t);
  if (j < toko.open || j > toko.close) throw new ValidasiError(`Toko buka ${toko.open} sampai ${toko.close}. Pilih jam di antara itu.`);
  return t.toISOString();
}
