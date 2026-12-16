/* JWT (HS256) dan hash password scrypt memakai modul bawaan Node, tanpa library tambahan.
   Diambil dari backend-tes (Ainurrahmahputri) saat penggabungan backend, 15 Des 2026. */
import crypto from "node:crypto";

const b64u = (x) => Buffer.from(x).toString("base64url");
const mac = (data, secret) => crypto.createHmac("sha256", secret).update(data).digest();

export function signJwt(payload, secret, ttlSec = 12 * 3600) {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${h}.${p}.${mac(h + "." + p, secret).toString("base64url")}`;
}

/* Mengembalikan isi token kalau valid dan belum kedaluwarsa, selain itu null. */
export function verifyJwt(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  try {
    if (JSON.parse(Buffer.from(h, "base64url").toString()).alg !== "HS256") return null;
    const want = mac(h + "." + p, secret);
    const got = Buffer.from(s, "base64url");
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    const pl = JSON.parse(Buffer.from(p, "base64url").toString());
    return pl.exp && pl.exp > Date.now() / 1000 ? pl : null;
  } catch {
    return null;
  }
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function verifyPassword(pw, stored) {
  const [t, saltHex, keyHex] = String(stored || "").split("$");
  // Hash rusak (salah ketik, terpotong) harus ditolak, jangan sampai semua password lolos.
  if (t !== "scrypt" || !/^[0-9a-f]{32}$/.test(saltHex || "") || !/^[0-9a-f]{128}$/.test(keyHex || "")) return false;
  const want = Buffer.from(keyHex, "hex");
  const key = crypto.scryptSync(String(pw), Buffer.from(saltHex, "hex"), want.length);
  return key.length === want.length && crypto.timingSafeEqual(key, want);
}

/* Bandingkan dua string tanpa membocorkan panjang lewat waktu. */
export function safeEqual(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
