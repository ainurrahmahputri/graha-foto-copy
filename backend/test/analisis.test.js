/*
  Tahap 7: analisis warna di latar belakang memakai layanan model (mode "ai").
  Layanan model diganti server tiruan dengan format yang sama persis seperti ai-service.
*/
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mulaiAiTiruan } from "./helpers/ai-tiruan.js";
import { buatRepoMemori } from "./helpers/repo-memori.js";
import { buatStorageMemori } from "./helpers/storage-memori.js";
import { setRepo, setStorage } from "../src/repositories/index.js";
import { hashPassword, signJwt } from "../src/utils/keamanan.js";
import { prediksiBerkas, normalisasiRespons, AnalisisError, PESAN } from "../src/services/klienAi.js";
import { buatAntrian } from "../src/services/antrianAnalisis.js";
import { getAntrian, pulihkanAnalisis, hapusPesananKedaluwarsa } from "../src/services/analisisLatar.js";
import { prosesAnalisis } from "../src/services/pesanan.js";
import { konfigurasiAnalisis } from "../src/config/analisis.js";
import { hitungHarga } from "../src/services/harga.js";

const RAHASIA = "rahasia-jwt-untuk-pengujian-minimal-32-karakter";
const KLIEN = "0b6d1c3e-8f6a-4c1e-9b0a-1f2e3d4c5b6a";
const KLIEN_LAIN = "7f1e2d3c-4b5a-4968-8776-655443322110";
const PDF = Buffer.from("%PDF-1.4\n% berkas uji tahap 7\n%%EOF\n");
let ai, server, base, repo, storage, ADMIN;
const diam = { warn() {}, error() {}, info() {} };

before(async () => {
  ai = await mulaiAiTiruan();
  Object.assign(process.env, {
    AI_URL: ai.url, AI_API_KEY: "kunci-layanan-ai-uji", AI_TIMEOUT_MS: "1000", AI_MAKS_PERCOBAAN: "2",
    ANALISIS_KONKURENSI: "2", AMBANG_CONFIDENCE: "0.6", BATAS_PESANAN_PER_MENIT: "100000",
    JWT_SECRET: RAHASIA, ADMIN_PASSWORD_HASH: hashPassword("password-admin-uji"),
  });
  ADMIN = signJwt({ sub: "admin", peran: "admin" }, RAHASIA, 600);
  const { default: app } = await import("../src/app.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server.close(); await ai.tutup(); });
beforeEach(async () => {
  await getAntrian().tunggu();
  ai.reset();
  repo = buatRepoMemori(); setRepo(repo);
  storage = buatStorageMemori(); setStorage(storage);
});

async function api(method, path, { body, klien, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (klien) headers["X-Client-Id"] = klien;
  if (admin) headers.Authorization = `Bearer ${admin}`;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

/** Buat pesanan 1 berkas, unggah PDF, konfirmasi. Mengembalikan kode dan respons konfirmasi. */
async function pesanDanKonfirmasi({ jumlahHalaman = 5, rangkap = 1, jenisKertas = "A4" } = {}) {
  const r = await api("POST", "/orders", { klien: KLIEN, body: { nama: "Uji AI", noWa: "081234567890", jenisKertas, rangkap, berkas: [{ nama: "tugas.pdf", ukuran: PDF.length, jumlahHalaman }] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  for (const u of r.body.upload) storage.unggah(u.path, PDF.length, "application/pdf", PDF);
  const k = await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN });
  return { code: r.body.code, k };
}

const CFG = { url: "", apiKey: "k", timeoutMs: 300, maksPercobaan: 3, jedaUlangMs: [0, 0, 0] };
const tanpaJeda = { tunggu: async () => {}, log: diam };

// ---------------- klien layanan model ----------------

test("klien AI: sukses, mengirim PDF multipart dengan nama .pdf dan kunci akses", async () => {
  ai.bawaan({ status: 200, halaman: [[0, 0, 0.99], [12.5, 30, 0.88]] });
  const h = await prediksiBerkas(PDF, { ...CFG, url: ai.url }, tanpaJeda);
  assert.deepEqual(h, { jumlahHalaman: 2, halaman: [
    { noHalaman: 1, persenWarna: 0, kelasWarna: 0, confidence: 0.99 },
    { noHalaman: 2, persenWarna: 12.5, kelasWarna: 30, confidence: 0.88 },
  ] });
  const req = ai.catatan[0];
  assert.match(req.contentType, /^multipart\/form-data/);
  assert.match(req.body.toString("latin1"), /name="file"; filename="berkas\.pdf"/);
  assert.ok(req.body.includes(PDF), "isi PDF terkirim utuh");
  assert.equal(req.auth, "Bearer k");
});

test("klien AI: gangguan sementara (503) dicoba ulang lalu berhasil", async () => {
  ai.urutan({ status: 503, detail: "sibuk" }, { status: 503, detail: "sibuk" }, { status: 200, halaman: [[5, 10, 0.9]] });
  const h = await prediksiBerkas(PDF, { ...CFG, url: ai.url }, tanpaJeda);
  assert.equal(h.halaman[0].kelasWarna, 10);
  assert.equal(ai.catatan.length, 3);
});

test("klien AI: berkas ditolak model (422) dan kunci ditolak (401) tidak dicoba ulang", async () => {
  ai.bawaan({ status: 422, detail: "Gagal memproses file (kemungkinan file rusak)" });
  await assert.rejects(prediksiBerkas(PDF, { ...CFG, url: ai.url }, tanpaJeda), (e) => e instanceof AnalisisError && e.pesanPengguna === PESAN.pdfRusak && !e.sementara);
  assert.equal(ai.catatan.length, 1);
  ai.reset(); ai.bawaan({ status: 401, detail: "Kunci tidak valid." });
  await assert.rejects(prediksiBerkas(PDF, { ...CFG, url: ai.url }, tanpaJeda), (e) => e.pesanPengguna === PESAN.tidakTersedia);
  assert.equal(ai.catatan.length, 1);
});

test("klien AI: tidak menjawab (timeout) dicoba sampai batas lalu gagal sementara", async () => {
  ai.bawaan({ status: 200, halaman: [[0, 0, 1]], tundaMs: 800 });
  const mulai = Date.now();
  await assert.rejects(prediksiBerkas(PDF, { ...CFG, url: ai.url, timeoutMs: 150 }, tanpaJeda), (e) => e.sementara && /150 ms/.test(e.message));
  assert.equal(ai.catatan.length, 3);
  assert.ok(Date.now() - mulai < 2000, "tidak menunggu sampai layanan selesai");
});

test("klien AI: respons rusak dan layanan mati", async () => {
  ai.bawaan({ status: 200, mentah: "<html>bukan json</html>" });
  await assert.rejects(prediksiBerkas(PDF, { ...CFG, url: ai.url }, tanpaJeda), (e) => e.pesanPengguna === PESAN.hasilTidakValid);
  assert.equal(ai.catatan.length, 1, "respons rusak tidak dicoba ulang");
  await assert.rejects(prediksiBerkas(PDF, { ...CFG, url: "http://127.0.0.1:9" }, tanpaJeda), (e) => e.sementara && e.pesanPengguna === PESAN.tidakTersedia);
});

test("normalisasi: format ai-service dan format kontrak", () => {
  assert.deepEqual(normalisasiRespons({ total_halaman: 1, rincian: [{ halaman: 1, persen_warna: 3.3, kelas_tarif: 10, confidence: 0.7 }] }),
    { jumlahHalaman: 1, halaman: [{ noHalaman: 1, persenWarna: 3.3, kelasWarna: 10, confidence: 0.7 }] });
  assert.deepEqual(normalisasiRespons({ jumlahHalaman: 1, halaman: [{ no: 1, persenWarna: 0, kelasWarna: 0 }] }),
    { jumlahHalaman: 1, halaman: [{ noHalaman: 1, persenWarna: 0, kelasWarna: 0, confidence: undefined }] });
  assert.throws(() => normalisasiRespons({ status: "ok" }), /rincian/);
});

// ---------------- antrian ----------------

test("antrian: batas konkurensi, tanpa duplikat, error tidak menghentikan antrian", async () => {
  let aktif = 0, puncak = 0;
  const selesai = [];
  const q = buatAntrian({ konkurensi: 2, log: diam, proses: async (c) => {
    aktif++; puncak = Math.max(puncak, aktif);
    await new Promise((r) => setTimeout(r, 20));
    aktif--;
    if (c === "B") throw new Error("gagal");
    selesai.push(c);
  } });
  for (const c of ["A", "B", "C", "D", "A"]) q.jadwalkan(c);
  assert.equal(q.status.menunggu + q.status.berjalan, 4, "A tidak masuk dua kali");
  await q.tunggu();
  assert.equal(puncak, 2);
  assert.deepEqual(selesai.sort(), ["A", "C", "D"]);
  assert.equal(q.adaDiAntrian("A"), false);
});

// ---------------- alur lengkap lewat HTTP (mode ai) ----------------

test("alur lengkap: konfirmasi 202 -> polling -> siap, harga dari kelas model, jumlah halaman dari PDF", async () => {
  // pelanggan menulis 5 halaman, PDF sebenarnya 3 halaman
  ai.bawaan({ status: 200, tundaMs: 150, halaman: [[0, 0, 0.98], [8.5, 10, 0.95], [52.1, 70, 0.41]] });
  const { code, k } = await pesanDanKonfirmasi({ jumlahHalaman: 5, rangkap: 2 });
  assert.equal(k.status, 202);
  assert.equal(k.body.statusAnalisis, "dihitung");

  const s1 = await api("GET", `/orders/${code}/status`, { klien: KLIEN });
  assert.equal(s1.status, 200);
  assert.equal(s1.headers.get("cache-control"), "no-store");
  assert.deepEqual([s1.body.statusAnalisis, s1.body.selesai, s1.body.hargaEstimasi], ["dihitung", false, null]);

  await getAntrian().tunggu();
  const s2 = await api("GET", `/orders/${code}/status`, { klien: KLIEN });
  const h = hitungHarga({ jenisKertas: "A4", halamanBw: 1, halamanWarna: { 10: 1, 70: 1 }, rangkap: 2, laminating: false });
  assert.deepEqual([s2.body.statusAnalisis, s2.body.selesai, s2.body.totalHalaman, s2.body.hargaEstimasi], ["siap", true, 3, h.hargaEstimasi]);
  assert.ok(ai.catatan[0].body.includes(PDF), "backend mengirim PDF yang diunggah pelanggan");
  assert.equal(ai.catatan[0].auth, "Bearer kunci-layanan-ai-uji");

  // pelanggan: tanpa confidence; admin: confidence + tanda perlu dicek (0,41 < 0,6)
  const pel = await api("GET", `/orders/${code}`, { klien: KLIEN });
  assert.deepEqual(pel.body.berkas[0].halaman[2], { no: 3, persenWarna: 52.1, kelasWarna: 70 });
  assert.equal(pel.body.ringkasanHalaman.perluDicek, undefined);
  const adm = await api("GET", `/orders/${code}`, { admin: ADMIN });
  assert.deepEqual(adm.body.berkas[0].halaman[2], { no: 3, persenWarna: 52.1, kelasWarna: 70, confidence: 0.41, perluDicek: true });
  assert.equal(adm.body.berkas[0].halaman[0].perluDicek, false);
  assert.equal(adm.body.ringkasanHalaman.perluDicek, 1);
});

test("status: pelanggan lain dan kode salah = 404", async () => {
  const { code } = await pesanDanKonfirmasi();
  await getAntrian().tunggu();
  assert.equal((await api("GET", `/orders/${code}/status`, { klien: KLIEN_LAIN })).status, 404);
  assert.equal((await api("GET", "/orders/GM-000000-ZZZZ/status", { klien: KLIEN })).status, 404);
  assert.equal((await api("GET", `/orders/${code}/status`, { admin: ADMIN })).status, 200);
});

test("PDF rusak: status gagal dengan pesan jelas; admin bisa menganalisis ulang setelah diperbaiki", async () => {
  ai.bawaan({ status: 422, detail: "Gagal memproses file (kemungkinan file rusak): cannot open broken document" });
  const { code } = await pesanDanKonfirmasi();
  await getAntrian().tunggu();
  const g = await api("GET", `/orders/${code}/status`, { klien: KLIEN });
  assert.deepEqual([g.body.statusAnalisis, g.body.selesai, g.body.pesanAnalisis], ["gagal", true, PESAN.pdfRusak]);
  assert.doesNotMatch(g.body.pesanAnalisis, /broken document/, "detail teknis tidak bocor ke pelanggan");

  assert.equal((await api("POST", `/orders/${code}/analisis-ulang`, { klien: KLIEN })).status, 401, "hanya admin");
  ai.bawaan({ status: 200, halaman: [[30, 30, 0.9]] });
  const u = await api("POST", `/orders/${code}/analisis-ulang`, { admin: ADMIN });
  assert.equal(u.status, 202);
  await getAntrian().tunggu();
  const s = await api("GET", `/orders/${code}/status`, { klien: KLIEN });
  assert.equal(s.body.statusAnalisis, "siap");
  assert.equal(s.body.pesanAnalisis, null);
  const lagi = await api("POST", `/orders/${code}/analisis-ulang`, { admin: ADMIN });
  assert.equal(lagi.status, 409, "pesanan yang sudah siap tidak dianalisis ulang");
});

test("layanan model sibuk lalu pulih: berhasil berkat percobaan ulang", async () => {
  ai.urutan({ status: 503, detail: "sibuk" }, { status: 200, halaman: [[0, 0, 1]] });
  const { code } = await pesanDanKonfirmasi();
  await getAntrian().tunggu();
  assert.equal((await api("GET", `/orders/${code}/status`, { klien: KLIEN })).body.statusAnalisis, "siap");
  assert.equal(ai.catatan.length, 2);
});

test("layanan model mati: gagal sementara dengan pesan untuk pelanggan", async () => {
  ai.bawaan({ status: 503, detail: "Service Unavailable" });
  const { code } = await pesanDanKonfirmasi();
  await getAntrian().tunggu();
  const s = await api("GET", `/orders/${code}/status`, { klien: KLIEN });
  assert.deepEqual([s.body.statusAnalisis, s.body.pesanAnalisis], ["gagal", PESAN.tidakTersedia]);
  assert.equal(ai.catatan.length, 2, "AI_MAKS_PERCOBAAN=2");
});

test("hasil model tidak lengkap atau terlalu banyak halaman: gagal, bukan harga yang salah", async () => {
  ai.bawaan({ status: 200, total: 3, halaman: [[0, 0, 1], [5, 10, 1]] }); // 3 halaman, rincian 2
  const a = await pesanDanKonfirmasi();
  await getAntrian().tunggu();
  const sa = await api("GET", `/orders/${a.code}/status`, { klien: KLIEN });
  assert.deepEqual([sa.body.statusAnalisis, sa.body.pesanAnalisis, sa.body.hargaEstimasi], ["gagal", PESAN.hasilTidakValid, null]);

  ai.bawaan({ status: 200, halaman: Array.from({ length: 301 }, () => [0, 0, 1]) });
  const b = await pesanDanKonfirmasi();
  await getAntrian().tunggu();
  const sb = await api("GET", `/orders/${b.code}/status`, { klien: KLIEN });
  assert.equal(sb.body.pesanAnalisis, PESAN.terlaluBanyakHalaman(300));
});

test("GET /health/ai: mode ai, model, antrian; 503 bila layanan tidak bisa dihubungi", async () => {
  const ok = await api("GET", "/health/ai");
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.mode, ok.body.model], ["ai", "CustomDualHeadCNN"]);
  assert.equal(typeof ok.body.antrian.berjalan, "number");
  const simpan = process.env.AI_URL;
  process.env.AI_URL = "http://127.0.0.1:9";
  try {
    const mati = await api("GET", "/health/ai");
    assert.equal(mati.status, 503);
    assert.equal(mati.body.status, "tidak_tersedia");
  } finally {
    process.env.AI_URL = simpan;
  }
});

// ---------------- pemulihan dan pembersihan ----------------

async function pesanan(status, iso) {
  repo._jam(iso);
  const o = await repo.insertOrder({ code: `GM-261215-${Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, "X").padEnd(4, "X")}`,
    client_id: KLIEN, nama_pelanggan: "X", no_wa: "081234567890", jenis_kertas: "A4", rangkap: 1, laminating: false, status_analisis: status });
  const [f] = await repo.insertFiles([{ order_id: o.id, idx: 0, nama_asli: "a.pdf", storage_path: `orders/${o.code}/0.pdf`, ukuran_bytes: 10, jumlah_halaman: 1 }]);
  storage.unggah(f.storage_path);
  return o;
}

test("pemulihan: saat start semua yang 'dihitung' dijadwalkan; penyapu hanya yang macet", async () => {
  const lama = await pesanan("dihitung", "2026-12-15T01:00:00Z");
  const baru = await pesanan("dihitung", "2026-12-15T02:00:00Z");
  await pesanan("siap", "2026-12-15T01:00:00Z");
  const dijadwalkan = [];
  const q = { adaDiAntrian: () => false, jadwalkan: (c) => (dijadwalkan.push(c), true) };
  const cfg = konfigurasiAnalisis();
  const sekarang = () => new Date("2026-12-15T02:10:00Z"); // 'lama' 70 menit, 'baru' 10 menit
  assert.equal(await pulihkanAnalisis({ repo, q, cfg, sekarang, hanyaMacet: true }), 1);
  assert.deepEqual(dijadwalkan, [lama.code]);
  dijadwalkan.length = 0;
  assert.equal(await pulihkanAnalisis({ repo, q, cfg, sekarang }), 2);
  assert.deepEqual(dijadwalkan.sort(), [lama.code, baru.code].sort());
});

test("pembersihan: pesanan yang tidak diunggah > 24 jam dihapus beserta berkasnya, yang lain tetap", async () => {
  const kedaluwarsa = await pesanan("menunggu_upload", "2026-12-13T00:00:00Z");
  const masihBaru = await pesanan("menunggu_upload", "2026-12-15T00:00:00Z");
  const selesai = await pesanan("siap", "2026-12-10T00:00:00Z");
  const n = await hapusPesananKedaluwarsa({ repo, storage, cfg: konfigurasiAnalisis(), sekarang: () => new Date("2026-12-15T06:00:00Z") });
  assert.equal(n, 1);
  assert.deepEqual(repo._data.orders.map((o) => o.code).sort(), [masihBaru.code, selesai.code].sort());
  assert.equal(storage.objek.has(`orders/${kedaluwarsa.code}/0.pdf`), false);
  assert.equal(storage.objek.has(`orders/${selesai.code}/0.pdf`), true);
});

test("proses ulang mengganti hasil lama (tanpa halaman ganda) dan hanya memproses status 'dihitung'", async () => {
  const o = await pesanan("dihitung", "2026-12-15T02:00:00Z");
  const hasil = (kelas2) => async () => ({ jumlahHalaman: 2, halaman: [{ noHalaman: 1, persenWarna: 0, kelasWarna: 0 }, { noHalaman: 2, persenWarna: 50, kelasWarna: kelas2 }] });
  await prosesAnalisis(repo, storage, o.code, { analisis: hasil(70), log: diam });
  await repo.updateOrder(o.id, { status_analisis: "dihitung", harga_estimasi: null, harga_mentah: null }); // seolah dijadwalkan ulang
  const kedua = await prosesAnalisis(repo, storage, o.code, { analisis: hasil(100), log: diam });
  assert.equal(kedua.status_analisis, "siap", "proses ulang berhasil, bukan gagal karena halaman ganda");
  assert.deepEqual(repo._data.pages.map((p) => [p.no_halaman, p.kelas_warna]).sort(), [[1, 0], [2, 100]], "hasil lama terganti");
  assert.equal(repo._data.files[0].jumlah_halaman, 2, "jumlah halaman diperbarui dari hasil model");
  assert.equal(await prosesAnalisis(repo, storage, o.code, { analisis: hasil(70), log: diam }), null, "status siap: dilewati");
});
