// Konfigurasi login admin dari .env. Dibaca setiap kali dipakai supaya perubahan .env langsung berlaku setelah restart.
export const MASA_BERLAKU_JAM = 12;

export function konfigurasiAdmin(env = process.env) {
  const secret = env.JWT_SECRET?.trim() || "";
  const user = env.ADMIN_USER?.trim() || "admin";
  const hash = env.ADMIN_PASSWORD_HASH?.trim() || "";
  const masalah = [];
  if (secret.length < 32) masalah.push("JWT_SECRET belum diisi atau kurang dari 32 karakter");
  if (!hash.startsWith("scrypt$")) masalah.push('ADMIN_PASSWORD_HASH belum diisi (buat dengan: npm run hash -- "passwordmu")');
  return { secret, user, hash, masalah };
}
