import { Router } from "express";
import * as c from "../controllers/pesanan.js";
import { batasPesanan } from "../middleware/batasPermintaan.js";

const router = Router();
const batas = batasPesanan(); // per IP, untuk endpoint yang menulis data

// Pelanggan (header X-Client-Id)
router.post("/", batas, c.wajibKlien, c.buat);                                   // 1. catat pesanan, terima signed upload URL
router.post("/:code/upload-url", batas, c.wajibKlien, c.urlUpload);              //    minta URL baru bila kedaluwarsa
router.post("/:code/upload-selesai", batas, c.wajibKlien, c.uploadSelesai);      // 3. konfirmasi setelah unggah ke Storage
router.get("/mine", c.wajibKlien, c.milikSaya);
router.post("/:code/bukti-url", batas, c.wajibKlien, c.urlUnggahBukti);
router.post("/:code/bukti-selesai", batas, c.wajibKlien, c.konfirmasiBukti);
router.get("/:code/bukti", c.wajibAdmin, c.lihatBukti);

// Admin (Authorization: Bearer <token dari POST /api/auth/login>)
router.get("/", c.wajibAdmin, c.daftar);
router.patch("/:code", c.wajibAdmin, c.ubah);
router.get("/:code/berkas/:idx", c.wajibAdmin, c.unduhBerkas);           // signed URL unduhan PDF
router.post("/:code/analisis-ulang", c.wajibAdmin, c.analisisUlang);      // jadwalkan ulang analisis yang gagal

// Pelanggan pemilik pesanan atau admin
router.get("/:code/status", c.aksesDetail, c.status);                   // ringkas, untuk polling analisis
router.get("/:code", c.aksesDetail, c.detail);

export default router;
