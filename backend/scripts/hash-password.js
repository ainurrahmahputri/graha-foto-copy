/* Pemakaian: npm run hash -- "passwordmu"
   Hasilnya ditaruh di ADMIN_PASSWORD_HASH (file .env atau variable di Railway). */
import { hashPassword } from "../src/utils/keamanan.js";

const pw = process.argv[2];
if (!pw || pw.length < 8) {
  console.error('Pakai: npm run hash -- "passwordmu" (minimal 8 karakter)');
  process.exit(1);
}
console.log(hashPassword(pw));
