/* Catatan pengeluaran toko untuk halaman Keuangan. Khusus admin. */
import { Router } from "express";
import { getRepo } from "../repositories/index.js";
import { wajibAdmin } from "../middleware/admin.js";
import { ValidasiError, TidakDitemukanError } from "../utils/errors.js";

const router = Router();
router.use(wajibAdmin);
router.get("/", async (_req, res) => res.json(await getRepo().listPengeluaran()));
router.post("/", async (req, res) => {
  const { tanggal, jumlah } = req.body ?? {};
  const keterangan = typeof req.body?.keterangan === "string" ? req.body.keterangan.trim() : "";
  if (typeof tanggal !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(Date.parse(tanggal))) throw new ValidasiError("Tanggal tidak valid.");
  if (!keterangan || keterangan.length > 200) throw new ValidasiError("Keterangan wajib diisi (maksimal 200 karakter).");
  if (!Number.isInteger(jumlah) || jumlah < 1 || jumlah > 1_000_000_000) throw new ValidasiError("Jumlah harus bilangan bulat rupiah.");
  res.status(201).json(await getRepo().insertPengeluaran({ tanggal, keterangan, jumlah }));
});
router.delete("/:id", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw new TidakDitemukanError();
  await getRepo().deletePengeluaran(req.params.id);
  res.status(204).end();
});

export default router;
