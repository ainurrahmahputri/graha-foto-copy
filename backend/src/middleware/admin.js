/*
  Akses admin dengan JWT dari POST /api/auth/login.
  Admin mengirim header "Authorization: Bearer <token>". Token berlaku 12 jam.
*/
import { verifyJwt } from "../utils/keamanan.js";
import { konfigurasiAdmin } from "../config/auth.js";

export function bacaAdmin(req) {
  const k = konfigurasiAdmin();
  if (k.masalah.length) return null;
  const m = (req.get("Authorization") || "").match(/^Bearer\s+(.+)$/);
  if (!m) return null;
  const isi = verifyJwt(m[1].trim(), k.secret);
  return isi && isi.peran === "admin" ? isi : null;
}

export const isAdmin = (req) => Boolean(bacaAdmin(req));

export function wajibAdmin(req, res, next) {
  const k = konfigurasiAdmin();
  if (k.masalah.length) {
    return res.status(503).json({ message: `Login admin belum dikonfigurasi: ${k.masalah.join("; ")}.` });
  }
  const isi = bacaAdmin(req);
  if (!isi) return res.status(401).json({ message: "Sesi admin tidak valid atau sudah habis. Silakan login lagi." });
  req.admin = isi;
  next();
}
