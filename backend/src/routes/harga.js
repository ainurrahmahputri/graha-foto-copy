import { Router } from "express";
import { getRepo } from "../repositories/index.js";
import { wajibAdmin } from "../middleware/admin.js";
import { tarifToko, validasiHarga } from "../services/hargaToko.js";

const bentuk = (t) => ({ tarif: t.tarif, kelas_warna: t.kelas_warna, laminating_per_lembar: t.laminating_per_lembar, jilid: t.jilid });
const router = Router();
router.get("/", async (_req, res) => res.json(bentuk(await tarifToko(getRepo()))));
router.put("/", wajibAdmin, async (req, res) => {
  await getRepo().saveHargaToko(validasiHarga(req.body));
  res.json(bentuk(await tarifToko(getRepo())));
});
export default router;
