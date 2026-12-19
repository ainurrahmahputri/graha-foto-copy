/* Pilihan jam ambil (WIB), diketik pelanggan, di dalam jam buka toko. */
import { dayKey, nowWIB, toMin } from "./format.js";

const dua = (n) => String(n).padStart(2, "0");
const fmt = (m) => dua(Math.floor(m / 60)) + ":" + dua(m % 60);

/* Rentang jam yang boleh dipilih, atau null kalau untuk hari itu sudah tidak sempat. */
export function batasJam(cfg, pickup) {
  const awal = toMin(cfg.open), akhir = toMin(cfg.close);
  const min = pickup === "today" ? Math.max(awal, nowWIB() + 30) : awal;
  return min > akhir ? null : { min: fmt(min), max: fmt(akhir) };
}
export const waktuAmbil = (d) => (d.jam ? `${dayKey(Date.now() + (d.pickup === "today" ? 0 : 864e5))}T${d.jam}:00+07:00` : null);
