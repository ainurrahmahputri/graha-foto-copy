import { Router } from "express";
import health from "./health.js";
import tarif from "./tarif.js";

const router = Router();
router.use("/health", health);
router.use("/tarif", tarif);

export default router;
