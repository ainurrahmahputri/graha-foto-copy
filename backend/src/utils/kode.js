import { randomInt } from "node:crypto";

// Tanpa I, O, 0, 1 supaya kode tidak tertukar saat dibacakan pelanggan ke admin.
const HURUF = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const POLA_KODE = /^GM-\d{6}-[A-Z0-9]{4}$/;

/** Tanggal YYMMDD menurut zona waktu bisnis (WIB). */
export function tanggalWIB(d = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "2-digit", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const ambil = (t) => p.find((x) => x.type === t).value;
  return ambil("year") + ambil("month") + ambil("day");
}

/** Kode pesanan, mis. GM-261215-K7QX. */
export function buatKode(d = new Date(), acak = randomInt) {
  let akhir = "";
  for (let i = 0; i < 4; i++) akhir += HURUF[acak(HURUF.length)];
  return `GM-${tanggalWIB(d)}-${akhir}`;
}
