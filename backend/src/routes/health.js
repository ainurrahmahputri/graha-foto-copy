import { Router } from "express";
import { cekDatabase } from "../config/supabase.js";

const router = Router();

// Dipakai untuk mengecek server hidup (juga oleh Railway).
router.get("/", (_req, res) => {
  res.json({ status: "ok", time: Date.now() });
});

// Mengecek koneksi ke Supabase. 200 bila terhubung, 503 bila belum dikonfigurasi atau gagal.
router.get("/db", async (_req, res) => {
  res.json({ ...(await cekDatabase()), time: Date.now() });
});

export default router;
