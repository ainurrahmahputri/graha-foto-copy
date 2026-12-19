import { Router } from "express";
import { cekDatabase } from "../config/supabase.js";
import { konfigurasiAnalisis } from "../config/analisis.js";
import { cekLayananAi } from "../services/klienAi.js";
import { getAntrian } from "../services/analisisLatar.js";

const router = Router();

// Dipakai untuk mengecek server hidup (juga oleh Railway).
router.get("/", (_req, res) => {
  res.json({ status: "ok", time: Date.now() });
});

// Mengecek koneksi ke Supabase. 200 bila terhubung, 503 bila belum dikonfigurasi atau gagal.
router.get("/db", async (_req, res) => {
  res.json({ ...(await cekDatabase()), time: Date.now() });
});

// Status analisis: mode, antrian, dan (mode ai) apakah layanan model bisa dihubungi.
router.get("/ai", async (_req, res) => {
  const cfg = konfigurasiAnalisis();
  const antrian = getAntrian().status;
  if (cfg.mode !== "ai") return res.json({ status: "ok", mode: "tiruan", antrian, catatan: "Analisis tiruan, bukan model sungguhan." });
  const cek = await cekLayananAi(cfg);
  res.status(cek.ok ? 200 : 503).json({ status: cek.ok ? "ok" : "tidak_tersedia", mode: "ai", model: cek.model, antrian, ...(cek.ok ? {} : { message: "Layanan analisis warna tidak bisa dihubungi." }) });
});

export default router;
