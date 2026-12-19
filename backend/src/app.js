import express from "express";
import cors from "cors";
import routes from "./routes/index.js";
import { notFound, errorHandler } from "./middleware/error.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // di belakang Railway: req.ip = IP pengguna (dipakai pembatas permintaan)

// CORS_ORIGIN boleh berisi beberapa origin dipisah koma. Kosong = izinkan semua (hanya untuk lokal).
const origins = (process.env.CORS_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
app.use(
  cors({
    origin: origins.length ? origins : true,
    allowedHeaders: ["Authorization", "X-Client-Id", "Content-Type"],
  })
);
app.use((_req, res, next) => {
  res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
  next();
});
app.use(express.json({ limit: "1mb" }));

app.use("/api", routes);

app.use(notFound);
app.use(errorHandler);

export default app;
