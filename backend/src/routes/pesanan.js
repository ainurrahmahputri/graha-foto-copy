import { Router } from "express";
import * as c from "../controllers/pesanan.js";

const router = Router();

// Pelanggan (header X-Client-Id)
router.post("/", c.wajibKlien, c.buat);                                   // 1. catat pesanan, terima signed upload URL
router.post("/:code/upload-url", c.wajibKlien, c.urlUpload);              //    minta URL baru bila kedaluwarsa
router.post("/:code/upload-selesai", c.wajibKlien, c.uploadSelesai);      // 3. konfirmasi setelah unggah ke Storage
router.get("/mine", c.wajibKlien, c.milikSaya);

// Admin (sementara: Authorization: Bearer <ADMIN_API_KEY>, diganti JWT di Tahap 8)
router.get("/", c.wajibAdmin, c.daftar);
router.patch("/:code", c.wajibAdmin, c.ubah);
router.get("/:code/berkas/:idx", c.wajibAdmin, c.unduhBerkas);           // signed URL unduhan PDF

// Pelanggan pemilik pesanan atau admin
router.get("/:code", c.aksesDetail, c.detail);

export default router;
