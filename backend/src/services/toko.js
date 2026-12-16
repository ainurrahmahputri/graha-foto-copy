/*
  Konfigurasi toko: nama, alamat, WA, jam buka/tutup, mode.
  Kunci JSON (name, address, wa, open, close, mode) sama dengan yang sudah dipakai frontend.
  mode: "auto" (ikut jam), "open" (paksa buka), "closed" (paksa tutup).
*/
import { ValidasiError } from "../utils/errors.js";

export const TOKO_BAWAAN = Object.freeze({
  name: "Graha Media Percetakan",
  address: "",
  wa: "",
  open: "08:00",
  close: "21:00",
  mode: "auto",
});

const JAM = /^([01]\d|2[0-3]):[0-5]\d$/;
const MODE = ["auto", "open", "closed"];

export function validasiToko(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ValidasiError("Data toko harus berupa objek JSON.");
  const teks = (v, maks, nama, wajib = false) => {
    if (v === undefined || v === null) v = "";
    if (typeof v !== "string") throw new ValidasiError(`${nama} harus berupa teks.`);
    const t = v.trim();
    if (wajib && !t) throw new ValidasiError(`${nama} wajib diisi.`);
    if (t.length > maks) throw new ValidasiError(`${nama} maksimal ${maks} karakter.`);
    return t;
  };
  const toko = {
    name: teks(body.name, 100, "Nama toko", true),
    address: teks(body.address, 200, "Alamat"),
    wa: teks(body.wa, 20, "Nomor WhatsApp"),
    open: teks(body.open, 5, "Jam buka", true),
    close: teks(body.close, 5, "Jam tutup", true),
    mode: body.mode ?? "auto",
  };
  if (toko.wa && !/^\+?[0-9][0-9 -]{6,18}$/.test(toko.wa)) throw new ValidasiError("Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890.");
  if (!JAM.test(toko.open) || !JAM.test(toko.close)) throw new ValidasiError("Jam buka dan tutup harus berformat JJ:MM, mis. 08:00.");
  if (toko.open >= toko.close) throw new ValidasiError("Jam tutup harus setelah jam buka.");
  if (!MODE.includes(toko.mode)) throw new ValidasiError(`Mode harus salah satu dari: ${MODE.join(", ")}.`);
  return toko;
}

/** Jam sekarang di WIB, format JJ:MM. */
export function jamWIB(d = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

export function bukaSekarang(toko, d = new Date()) {
  if (toko.mode === "open") return true;
  if (toko.mode === "closed") return false;
  const j = jamWIB(d);
  return j >= toko.open && j < toko.close;
}

/** GET /api/config (publik) */
export async function ambilToko(repo, { sekarang = () => new Date() } = {}) {
  const tersimpan = await repo.getShopConfig();
  const shop = { ...TOKO_BAWAAN, ...(tersimpan ?? {}) };
  return { shop, isOpen: bukaSekarang(shop, sekarang()) };
}

/** PUT /api/config (admin) */
export async function simpanToko(repo, body, opsi) {
  await repo.saveShopConfig(validasiToko(body));
  return ambilToko(repo, opsi);
}
