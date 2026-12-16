import { konfigurasiAdmin, MASA_BERLAKU_JAM } from "../config/auth.js";
import { signJwt, verifyPassword, safeEqual } from "../utils/keamanan.js";
import { ValidasiError } from "../utils/errors.js";

class AuthError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

/** POST /api/auth/login */
export function login(body) {
  const k = konfigurasiAdmin();
  if (k.masalah.length) throw new AuthError(`Login admin belum dikonfigurasi: ${k.masalah.join("; ")}.`, 503);
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!username || !password) throw new ValidasiError("Username dan password wajib diisi.");
  // Keduanya selalu diperiksa (waktu proses sama) agar tidak bocor mana yang salah.
  const userCocok = safeEqual(username, k.user);
  const passwordCocok = verifyPassword(password, k.hash);
  if (!userCocok || !passwordCocok) throw new AuthError("Username atau password salah.", 401);
  return { token: signJwt({ sub: k.user, peran: "admin" }, k.secret, MASA_BERLAKU_JAM * 3600), berlakuJam: MASA_BERLAKU_JAM };
}
