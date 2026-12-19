import { Router } from "express";
import health from "./health.js";
import tarif from "./tarif.js";
import auth from "./auth.js";
import toko from "./toko.js";
import pesanan from "./pesanan.js";
import akun from "./akun.js";
import pengeluaran from "./pengeluaran.js";
import harga from "./harga.js";
import stok from "./stok.js";
import perawatan from "./perawatan.js";
import chat from "./chat.js";

const router = Router();
router.use("/health", health);
router.use("/tarif", tarif);
router.use("/auth", auth);
router.use("/config", toko);
router.use("/orders", pesanan);
router.use("/akun", akun);
router.use("/expenses", pengeluaran);
router.use("/harga", harga);
router.use("/stok", stok);
router.use("/perawatan", perawatan);
router.use("/chat", chat);

export default router;
