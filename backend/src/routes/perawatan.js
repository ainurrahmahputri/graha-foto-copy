/* Hapus PDF pesanan yang sudah lama selesai (hemat kapasitas Supabase, menjaga privasi pelanggan). */
import { Router } from "express";
import { getRepo, getStorage } from "../repositories/index.js";
import { wajibAdmin } from "../middleware/admin.js";

export const HARI = 30;
const cari = async () => {
  const rows = await getRepo().listSelesaiSebelum(new Date(Date.now() - HARI * 864e5).toISOString());
  return rows.flatMap((o) => (o.order_files ?? []).filter((f) => f.upload_selesai));
};
const router = Router();
router.use(wajibAdmin);
router.get("/file-lama", async (_req, res) => res.json({ jumlah: (await cari()).length, hari: HARI }));
router.post("/file-lama", async (_req, res) => {
  const files = await cari();
  if (files.length) {
    await getStorage().hapus(files.map((f) => f.storage_path));
    for (const f of files) await getRepo().updateFile(f.id, { upload_selesai: false });
  }
  res.json({ terhapus: files.length });
});
export default router;
