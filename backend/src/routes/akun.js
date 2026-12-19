/*
  Akun pelanggan: nomor WA + PIN 6 angka. Akun hanya menyimpan client_id milik pelanggan,
  supaya riwayat pesanannya bisa dibuka lagi dari perangkat lain.
*/
import { Router } from "express";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getRepo } from "../repositories/index.js";
import { wajibKlien } from "../middleware/klien.js";
import { batasLogin } from "../middleware/batasPermintaan.js";
import { wajibAdmin } from "../middleware/admin.js";
import { ValidasiError } from "../utils/errors.js";

const MAKS_GAGAL = 5, KUNCI_MENIT = 15;
const hash = (pin, garam = randomBytes(16).toString("hex")) => `${garam}:${scryptSync(pin, garam, 32).toString("hex")}`;
const cocok = (pin, simpan) => timingSafeEqual(Buffer.from(hash(pin, simpan.split(":")[0])), Buffer.from(simpan));

function baca(body) {
  let wa = typeof body?.noWa === "string" ? body.noWa.replace(/[\s+-]/g, "") : "";
  if (wa.startsWith("62")) wa = "0" + wa.slice(2);
  if (!/^0[0-9]{8,14}$/.test(wa)) throw new ValidasiError("Nomor WhatsApp tidak valid. Contoh: 081234567890.");
  if (typeof body.pin !== "string" || !/^[0-9]{6}$/.test(body.pin)) throw new ValidasiError("PIN harus 6 angka.");
  return { wa, pin: body.pin };
}

const router = Router();
const batas = batasLogin();

router.post("/daftar", batas, wajibKlien, async (req, res) => {
  const { wa, pin } = baca(req.body);
  try {
    await getRepo().insertAkun({ no_wa: wa, pin_hash: hash(pin), client_id: req.clientId });
  } catch (e) {
    if (e.code === "23505") throw new ValidasiError("Nomor ini sudah terdaftar. Pilih Masuk.", 409);
    throw e;
  }
  res.status(201).json({ noWa: wa, clientId: req.clientId });
});

router.post("/masuk", batas, async (req, res) => {
  const { wa, pin } = baca(req.body);
  const repo = getRepo();
  const a = await repo.getAkun(wa);
  if (!a) throw new ValidasiError("Nomor atau PIN salah.", 401);
  if (a.kunci_sampai && Date.parse(a.kunci_sampai) > Date.now()) throw new ValidasiError(`Terlalu sering salah PIN. Coba lagi ${KUNCI_MENIT} menit lagi.`, 429);
  if (!cocok(pin, a.pin_hash)) {
    const n = a.gagal + 1, kunci = n >= MAKS_GAGAL;
    await repo.updateAkun(wa, { gagal: kunci ? 0 : n, kunci_sampai: kunci ? new Date(Date.now() + KUNCI_MENIT * 60_000).toISOString() : null });
    throw new ValidasiError("Nomor atau PIN salah.", 401);
  }
  if (a.gagal) await repo.updateAkun(wa, { gagal: 0, kunci_sampai: null });
  res.json({ noWa: wa, clientId: a.client_id });
});

/* Lupa PIN: pelanggan menghubungi toko, admin memasang PIN baru. */
router.post("/reset", wajibAdmin, async (req, res) => {
  const { wa, pin } = baca(req.body);
  const repo = getRepo();
  if (!(await repo.getAkun(wa))) throw new ValidasiError("Nomor ini belum punya akun.", 404);
  await repo.updateAkun(wa, { pin_hash: hash(pin), gagal: 0, kunci_sampai: null });
  res.json({ noWa: wa });
});

export default router;
