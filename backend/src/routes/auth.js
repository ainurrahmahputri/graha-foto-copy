import { Router } from "express";
import { login } from "../services/auth.js";
import { batasLogin } from "../middleware/batasPermintaan.js";

const router = Router();
router.post("/login", batasLogin(), (req, res) => res.json(login(req.body)));

export default router;
