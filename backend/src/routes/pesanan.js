import { Router } from "express";
import * as c from "../controllers/pesanan.js";

const router = Router();

// Pelanggan (header X-Client-Id)
router.post("/", c.wajibKlien, c.buat);
router.get("/mine", c.wajibKlien, c.milikSaya);

// Admin (sementara: Authorization: Bearer <ADMIN_API_KEY>, diganti JWT di Tahap 8)
router.get("/", c.wajibAdmin, c.daftar);
router.patch("/:code", c.wajibAdmin, c.ubah);

// Pelanggan pemilik pesanan atau admin
router.get("/:code", c.aksesDetail, c.detail);

export default router;
