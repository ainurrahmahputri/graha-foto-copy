/*
  Uji alur upload ke Supabase sungguhan (Tahap 6).
  Prasyarat: backend/.env terisi dan server berjalan (npm run dev) di terminal lain.
  Jalankan:  npm run uji:upload            (data uji dibiarkan, bisa dilihat di Supabase)
             npm run uji:upload -- --hapus  (data uji dihapus lagi setelah selesai)

  Skrip ini meniru frontend: membuat pesanan, mengunggah PDF lewat signed URL,
  mengonfirmasi upload, lalu (bila ADMIN_PASSWORD diisi di terminal) login dan mengunduh ulang sebagai admin.
*/
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
const BUCKET = process.env.SUPABASE_BUCKET || "order-files";
const HAPUS = process.argv.includes("--hapus");
const klien = randomUUID();

// PDF satu halaman yang valid dan sangat kecil
const isiPdf = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
  "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

const langkah = (n, t) => console.log(`\n[${n}] ${t}`);
async function api(method, path, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "X-Client-Id": klien, ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${json.message ?? JSON.stringify(json)}`);
  return json;
}

async function main() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di backend/.env dulu.");
  // Frontend memakai publishable/anon key; skrip ini memakai key dari .env karena berjalan di laptop sendiri.
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  langkah(1, "Cek server, database, dan layanan analisis");
  console.log("    database:", (await api("GET", "/health/db")).database);
  const ai = await fetch(`${BASE}/health/ai`).then((r) => r.json());
  console.log(`    analisis: mode ${ai.mode}${ai.mode === "ai" ? `, layanan ${ai.status}${ai.model ? ` (${ai.model})` : ""}` : " (bukan model sungguhan)"}`);

  langkah(2, "Buat pesanan (status menunggu_upload + signed upload URL)");
  const o = await api("POST", "/orders", {
    nama: "Uji Upload", noWa: "081234567890", jenisKertas: "A4", rangkap: 1, laminating: false,
    berkas: [{ nama: "uji.pdf", ukuran: isiPdf.length, jumlahHalaman: 1 }],
  });
  console.log(`    kode ${o.code}, status ${o.statusAnalisis}, ${o.upload.length} URL upload`);

  langkah(3, "Konfirmasi sebelum upload (harus ditolak)");
  try { await api("POST", `/orders/${o.code}/upload-selesai`); console.log("    ✗ TIDAK ditolak, ada yang salah"); }
  catch (e) { console.log("    ✓ ditolak:", e.message.split(": ").slice(1).join(": ")); }

  langkah(4, "Unggah PDF langsung ke Supabase Storage lewat signed URL");
  for (const u of o.upload) {
    const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(u.path, u.token, new Blob([isiPdf], { type: "application/pdf" }));
    if (error) throw new Error(`Upload ${u.path} gagal: ${error.message}`);
    console.log(`    ✓ ${u.path}`);
  }

  langkah(5, "Konfirmasi upload -> backend mengecek Storage, analisis berjalan di latar belakang");
  const k = await api("POST", `/orders/${o.code}/upload-selesai`);
  console.log(`    status ${k.statusAnalisis}, upload selesai: ${k.berkas.every((b) => b.uploadSelesai)}`);

  langkah(6, "Polling GET /orders/:code/status sampai analisis selesai");
  const mulai = Date.now();
  let st;
  do {
    await new Promise((r) => setTimeout(r, 1500));
    st = await api("GET", `/orders/${o.code}/status`);
    process.stdout.write(`    ${((Date.now() - mulai) / 1000).toFixed(1)} dtk: ${st.statusAnalisis}\n`);
  } while (!st.selesai && Date.now() - mulai < 180_000);
  if (st.statusAnalisis === "siap") {
    const d = await api("GET", `/orders/${o.code}`);
    console.log(`    ✓ siap: ${d.totalHalaman} halaman, harga Rp${d.harga.estimasi}`);
    for (const h of d.berkas[0].halaman) console.log(`      halaman ${h.no}: ${h.persenWarna}% -> kelas ${h.kelasWarna}`);
  } else {
    console.log(`    ✗ ${st.statusAnalisis}: ${st.pesanAnalisis ?? "belum selesai setelah 3 menit"}`);
  }

  if (process.env.ADMIN_PASSWORD) {
    langkah(7, "Admin login, lalu mengunduh berkas lewat signed URL");
    const { token } = await api("POST", "/auth/login", { username: process.env.ADMIN_USER || "admin", password: process.env.ADMIN_PASSWORD });
    const d = await api("GET", `/orders/${o.code}/berkas/0`, undefined, { Authorization: `Bearer ${token}` });
    const unduhan = Buffer.from(await (await fetch(d.url)).arrayBuffer());
    console.log(unduhan.equals(isiPdf) ? `    ✓ isi berkas sama persis (${unduhan.length} byte)` : "    ✗ isi berkas BERBEDA");
  } else {
    console.log('\n(lewati langkah 7: isi password admin dulu di terminal, mis. PowerShell: $env:ADMIN_PASSWORD="passwordmu"; npm run uji:upload)');
  }

  if (HAPUS) {
    langkah(8, "Menghapus data uji");
    await supabase.storage.from(BUCKET).remove(o.upload.map((u) => u.path));
    await supabase.from("orders").delete().eq("code", o.code);
    console.log("    ✓ dihapus");
  } else {
    console.log(`\nSelesai. Lihat pesanan ${o.code} di Table Editor dan bucket ${BUCKET} di Storage.`);
  }
}

// exitCode (bukan process.exit) agar Node di Windows menutup koneksi dengan rapi.
main().catch((e) => {
  console.error("\n✗ GAGAL:", e.message, e.cause?.code ? `(${e.cause.code})` : "");
  if (/-> 500/.test(e.message)) console.error("  Lihat pesan error lengkap di terminal yang menjalankan `npm run dev`.");
  process.exitCode = 1;
});
