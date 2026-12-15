/*
  Penjaga akses admin SEMENTARA, dipakai sampai Tahap 8 (login admin + JWT).
  Admin mengirim header "Authorization: Bearer <ADMIN_API_KEY>".
  Kunci minimal 16 karakter, disimpan hanya di backend/.env.
*/
import { createHash, timingSafeEqual } from "node:crypto";

const hash = (s) => createHash("sha256").update(s).digest();

function kunciAdmin() {
  const k = process.env.ADMIN_API_KEY?.trim();
  return k && k.length >= 16 ? k : null;
}

export function isAdmin(req) {
  const kunci = kunciAdmin();
  const m = (req.get("Authorization") || "").match(/^Bearer\s+(.+)$/);
  if (!kunci || !m) return false;
  return timingSafeEqual(hash(m[1].trim()), hash(kunci)); // perbandingan waktu-konstan
}

export function wajibAdmin(req, res, next) {
  if (!kunciAdmin()) {
    return res.status(503).json({ message: "Akses admin belum dikonfigurasi. Isi ADMIN_API_KEY (minimal 16 karakter) di backend/.env." });
  }
  if (!isAdmin(req)) return res.status(401).json({ message: "Akses admin ditolak. Silakan login sebagai admin." });
  req.admin = true;
  next();
}
