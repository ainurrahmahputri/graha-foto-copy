import { Router } from "express";
import { getRepo } from "../repositories/index.js";
import { wajibAdmin } from "../middleware/admin.js";
import { ambilToko, simpanToko } from "../services/toko.js";

const router = Router();
router.get("/", async (_req, res) => res.json(await ambilToko(getRepo())));            // publik
router.put("/", wajibAdmin, async (req, res) => res.json(await simpanToko(getRepo(), req.body)));

export default router;
