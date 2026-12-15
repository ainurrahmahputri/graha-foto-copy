import "dotenv/config";
import crypto from "node:crypto";
import { hashPassword } from "./security.js";

const origins = (v) => (v || "http://localhost:5173").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

/* Baca environment variable. Mengembalikan { config, problems }; kalau problems tidak kosong, server tidak boleh jalan. */
export function loadConfig(env = process.env) {
  const mode = env.DB_MODE || (env.SUPABASE_URL ? "supabase" : "memory");
  const problems = [];
  const config = {
    port: Number(env.PORT) || 3000,
    corsOrigins: origins(env.FRONTEND_ORIGIN),
    dbMode: mode,
    supabaseUrl: env.SUPABASE_URL || "",
    supabaseKey: env.SUPABASE_SERVICE_KEY || "",
    jwtSecret: env.JWT_SECRET || "",
    adminUser: env.ADMIN_USER || "admin",
    adminPasswordHash: env.ADMIN_PASSWORD_HASH || "",
    aiUrl: env.AI_URL || "",
    aiTimeoutMs: Number(env.AI_TIMEOUT_MS) || 15000,
    warnings: [],
  };

  if (mode === "supabase") {
    if (!config.supabaseUrl) problems.push("SUPABASE_URL belum diisi.");
    if (!config.supabaseKey) problems.push("SUPABASE_SERVICE_KEY belum diisi.");
    if (config.jwtSecret.length < 32) problems.push("JWT_SECRET belum diisi atau kurang dari 32 karakter.");
    if (!config.adminPasswordHash) problems.push('ADMIN_PASSWORD_HASH belum diisi. Buat dengan: npm run hash -- "passwordmu"');
  } else if (mode === "memory") {
    // Mode uji coba: boleh tanpa pengaturan apa pun.
    if (!config.jwtSecret) config.jwtSecret = crypto.randomBytes(32).toString("hex");
    if (!config.adminPasswordHash) {
      config.adminPasswordHash = hashPassword("graha2026");
      config.warnings.push(`Mode uji: login admin memakai "${config.adminUser}" / "graha2026".`);
    }
  } else {
    problems.push('DB_MODE harus "memory" atau "supabase".');
  }
  return { config, problems };
}
