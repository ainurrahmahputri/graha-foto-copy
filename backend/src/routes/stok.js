import { Router } from "express";
import { getRepo } from "../repositories/index.js";
import { wajibAdmin } from "../middleware/admin.js";
import { ValidasiError } from "../utils/errors.js";

const router = Router();
router.use(wajibAdmin);
router.get("/", async (_req, res) => res.json({ items: await getRepo().getStok() }));
router.put("/", async (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length > 200) throw new ValidasiError("Daftar stok tidak valid.");
  const bersih = items.map((x) => {
    const n = typeof x?.n === "string" ? x.n.trim() : "";
    if (!n || n.length > 100) throw new ValidasiError("Nama item wajib diisi (maksimal 100 karakter).");
    if (![x.q, x.min].every((v) => Number.isInteger(v) && v >= 0 && v <= 1_000_000)) throw new ValidasiError(`Jumlah stok "${n}" tidak valid.`);
    return { n, q: x.q, min: x.min };
  });
  await getRepo().saveStok(bersih);
  res.json({ items: bersih });
});
export default router;
