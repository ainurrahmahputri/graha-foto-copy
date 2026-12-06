import { Router } from "express";
import { tarif, kelas } from "../config/tarif.js";

const router = Router();

// Publik: daftar harga dan batas kelas warna, supaya frontend memakai sumber yang sama dengan server.
// Frontend boleh menghitung pratinjau dari data ini, tetapi harga resmi tetap dihitung backend.
const body = {
  versi: tarif.versi,
  satuan: tarif.satuan,
  kelas_warna: tarif.kelas_warna,
  tarif: tarif.tarif,
  tarif_simulasi: tarif.tarif_simulasi ?? [],
  laminating_per_lembar: tarif.laminating_per_lembar,
  pembulatan: tarif.pembulatan,
  batas_kelas: { bawah: kelas.batas_bawah, atas: kelas.batas_atas, eps_nol: kelas.eps_nol },
};

router.get("/", (_req, res) => {
  res.set("Cache-Control", "public, max-age=60");
  res.json(body);
});

export default router;
