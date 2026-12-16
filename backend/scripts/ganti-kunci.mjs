/* Ganti secret key Supabase, password admin, dan JWT_SECRET di backend/.env. Jalankan lewat GANTI-KUNCI.bat */
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { hashPassword, verifyPassword } from "../src/utils/keamanan.js";

const file = fileURLToPath(new URL("../.env", import.meta.url));
let env;
try { env = readFileSync(file, "utf8"); } catch { console.log("File backend/.env tidak ketemu. Tidak ada yang diubah."); process.exit(1); }
const url = (env.match(/^SUPABASE_URL=(.*)$/m)?.[1] || "").trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");

const rl = createInterface({ input: process.stdin });
const baris = rl[Symbol.asyncIterator]();
const tanya = async (q) => {
  process.stdout.write(q);
  const r = await baris.next();
  if (r.done) { console.log("\nDibatalkan. Tidak ada yang diubah."); process.exit(1); }
  return r.value.trim();
};

let key;
for (;;) {
  key = await tanya("\n1) Paste secret key BARU dari Supabase (depannya sb_secret_), lalu Enter:\n> ");
  if (!/^sb_secret_[\w-]+$/.test(key)) { console.log("   Itu bukan secret key. Harus diawali sb_secret_ (bukan sb_publishable_)."); continue; }
  if (env.includes(key)) { console.log("   Itu masih key yang LAMA. Buat dulu yang baru di Supabase."); continue; }
  console.log("   Ngecek key ke Supabase...");
  try {
    const r = await fetch(url + "/rest/v1/orders?select=*&limit=1", { headers: { apikey: key }, signal: AbortSignal.timeout(15000) });
    if (r.ok) { console.log("   OK, key-nya bisa dipakai."); break; }
    console.log(`   Supabase nolak key ini (kode ${r.status}). Copy ulang pakai tombol Copy.`);
  } catch { console.log("   Tidak bisa nyambung ke Supabase. Cek internet, lalu coba lagi."); }
}
let pw;
for (;;) {
  pw = await tanya("\n2) Ketik password admin BARU (minimal 12 karakter), lalu Enter:\n> ");
  if (pw.length < 12) { console.log("   Kependekan, minimal 12 karakter."); continue; }
  if (await tanya("   Ketik sekali lagi:\n> ") !== pw) { console.log("   Nggak sama. Ulangi."); continue; }
  break;
}
rl.close();
const hash = await hashPassword(pw);
if (!(await verifyPassword(pw, hash))) { console.log("Gagal bikin hash. Tidak ada yang diubah."); process.exit(1); }
const nl = env.includes("\r\n") ? "\r\n" : "\n";
const pasang = (k, v) => {
  const re = new RegExp(`^${k}=[^\\r\\n]*`, "m");
  env = re.test(env) ? env.replace(re, () => `${k}=${v}`) : env + `${nl}${k}=${v}${nl}`;
};
pasang("SUPABASE_SERVICE_ROLE_KEY", key);
pasang("JWT_SECRET", randomBytes(48).toString("hex"));
pasang("ADMIN_PASSWORD_HASH", hash);
writeFileSync(file, env);
console.log("\nSELESAI.\n- Secret key: sudah diganti\n- Password admin: sudah diganti\n- JWT secret: sudah diganti (dibuat acak)");
