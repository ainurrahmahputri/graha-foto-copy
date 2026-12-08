/* Lapisan HTTP (Express). Hanya menerjemahkan request ke service dan sebaliknya. */
import express from "express";
import cors from "cors";
import multer from "multer";
import { HttpError } from "./service.js";

/* Pembatas sederhana per alamat IP, disimpan di memori. */
function rateLimit(max, windowMs) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    let h = hits.get(req.ip);
    if (!h || h.reset <= now) { h = { n: 0, reset: now + windowMs }; hits.set(req.ip, h); }
    if (++h.n > max) {
      res.set("Retry-After", String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ message: "Terlalu banyak percobaan. Coba lagi sebentar." });
    }
    next();
  };
}

export function createApp({ service, config }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // di belakang Railway, supaya req.ip adalah IP pengguna
  app.use(cors({
    origin: config.corsOrigins.includes("*") ? true : config.corsOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "X-Client-Id", "Content-Type"],
    maxAge: 600,
  }));
  app.use(express.json({ limit: "200kb" }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 10, fields: 10 } });
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const clientId = (req) => String(req.get("x-client-id") || "").trim().slice(0, 80);
  const admin = (req, res, next) => {
    const m = /^Bearer (.+)$/.exec(req.get("authorization") || "");
    if (!m || !service.verifyAdmin(m[1])) return res.status(401).json({ message: "Masuk sebagai admin dulu." });
    next();
  };
  const sendFile = (res, f) => {
    res.set({ "Content-Type": f.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
    res.send(f.buffer);
  };
  const loginLimit = rateLimit(10, 60_000);
  const orderLimit = rateLimit(20, 60_000);
  const proofLimit = rateLimit(20, 60_000);

  const api = express.Router();
  api.get("/health", (req, res) => res.json({ ok: true }));

  /* auth */
  api.post("/auth/login", loginLimit, wrap(async (req, res) => {
    res.json(service.login(req.body?.username, req.body?.password));
  }));

  /* konfigurasi toko */
  api.get("/config", wrap(async (req, res) => res.json(await service.getConfig())));
  api.put("/config", admin, wrap(async (req, res) => res.json(await service.saveShop(req.body))));
  api.put("/config/photo", admin, upload.single("file"), wrap(async (req, res) => res.json(await service.setAsset("photo", req.file))));
  api.delete("/config/photo", admin, wrap(async (req, res) => { await service.clearAsset("photo"); res.status(204).end(); }));
  api.put("/config/qris", admin, upload.single("file"), wrap(async (req, res) => res.json(await service.setAsset("qris", req.file))));

  /* pesanan pelanggan. "/orders/mine" harus di atas "/orders/:code" */
  api.post("/orders", orderLimit, upload.array("files", 10), wrap(async (req, res) => {
    const o = await service.createOrder({ clientId: clientId(req), rawData: req.body?.data, files: req.files || [] });
    res.status(201).json(o);
  }));
  api.get("/orders/mine", wrap(async (req, res) => res.json(await service.myOrders(clientId(req)))));
  api.post("/orders/:code/proof", proofLimit, upload.single("file"), wrap(async (req, res) => {
    res.json(await service.sendProof({ code: req.params.code, clientId: clientId(req), method: req.body?.method, file: req.file }));
  }));

  /* pesanan admin */
  api.get("/orders", admin, wrap(async (req, res) => res.json(await service.listOrders(req.query.status))));
  api.patch("/orders/:code", admin, wrap(async (req, res) => res.json(await service.updateOrder(req.params.code, req.body))));
  api.get("/orders/:code/files/:index", admin, wrap(async (req, res) => sendFile(res, await service.getFile(req.params.code, Number(req.params.index)))));
  api.get("/orders/:code/proof", admin, wrap(async (req, res) => sendFile(res, await service.getProof(req.params.code))));

  /* stok dan keuangan */
  api.get("/inventory", admin, wrap(async (req, res) => res.json(await service.getInventory())));
  api.put("/inventory", admin, wrap(async (req, res) => res.json(await service.saveInventory(req.body))));
  api.get("/finance/expenses", admin, wrap(async (req, res) => res.json(await service.listExpenses())));
  api.post("/finance/expenses", admin, wrap(async (req, res) => res.status(201).json(await service.addExpense(req.body))));
  api.delete("/finance/expenses/:id", admin, wrap(async (req, res) => { await service.deleteExpense(req.params.id); res.status(204).end(); }));

  app.use("/api", api);
  app.get("/", (req, res) => res.json({ ok: true, name: "graha-backend" }));
  app.use((req, res) => res.status(404).json({ message: "Alamat tidak ditemukan." }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...err.extra });
    if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ message: "Berkas terlalu besar." });
    if (err instanceof multer.MulterError) return res.status(400).json({ message: "Unggahan tidak valid." });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ message: "Format JSON salah." });
    if (err?.type === "entity.too.large") return res.status(413).json({ message: "Data terlalu besar." });
    console.error(err);
    res.status(500).json({ message: "Server sedang bermasalah. Coba lagi sebentar." });
  });

  return app;
}
