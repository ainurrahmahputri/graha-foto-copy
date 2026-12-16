import { Router } from "express";
import health from "./health.js";
import tarif from "./tarif.js";
import auth from "./auth.js";
import toko from "./toko.js";
import pesanan from "./pesanan.js";

const router = Router();
router.use("/health", health);
router.use("/tarif", tarif);
router.use("/auth", auth);
router.use("/config", toko);
router.use("/orders", pesanan);

export default router;
