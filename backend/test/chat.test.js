/*
  Chatbot FAQ: POST /api/chat meneruskan pertanyaan ke ai-service (POST {AI_URL}/chat).
  Layanan diganti server tiruan dengan format yang sama seperti ai-service/app/main.py.
*/
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { tanyaChat, validasiPesanChat, PESAN_CHAT } from "../src/services/klienChat.js";
import { konfigurasiAnalisis } from "../src/config/analisis.js";
import { setRepo } from "../src/repositories/index.js";
import { buatRepoMemori } from "./helpers/repo-memori.js";

const diam = { warn() {}, error() {}, info() {} };
let ai, catatan, balasan, server, base, repo, nomorIp = 0;
const KLIEN = "3f2b9c1e-7a4d-4e8b-9c2f-1a2b3c4d5e6f";
const KLIEN_LAIN = "8a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

before(async () => {
  catatan = [];
  ai = http.createServer((req, res) => {
    const bagian = [];
    req.on("data", (c) => bagian.push(c));
    req.on("end", async () => {
      const kirim = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(typeof obj === "string" ? obj : JSON.stringify(obj)); };
      if (req.method !== "POST" || req.url !== "/chat") return kirim(404, { detail: "Not Found" });
      catatan.push({ auth: req.headers.authorization ?? null, body: JSON.parse(Buffer.concat(bagian).toString() || "{}") });
      const r = balasan;
      if (r.tundaMs) await new Promise((t) => setTimeout(t, r.tundaMs));
      kirim(r.status, r.body);
    });
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  Object.assign(process.env, {
    AI_URL: `http://127.0.0.1:${ai.address().port}`, AI_API_KEY: "kunci-layanan-ai-uji", ANALISIS_MODE: "ai",
    AI_TIMEOUT_CHAT_MS: "1500", BATAS_CHAT_PER_MENIT: "6",
    JWT_SECRET: "rahasia-jwt-untuk-pengujian-minimal-32-karakter",
  });
  repo = buatRepoMemori(); setRepo(repo);
  const { default: app } = await import("../src/app.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.closeAllConnections?.(); server.close();
  ai.closeAllConnections?.(); await new Promise((r) => ai.close(r));
});
beforeEach(() => {
  catatan.length = 0;
  balasan = { status: 200, body: { intent: "tarif", jawaban: "Tarif A4 hitam putih mulai Rp334 per halaman.", sumber: ["01_tarif_dan_pembulatan.md"] } };
});

// Setiap pemanggilan memakai IP palsu sendiri (trust proxy = 1 membaca X-Forwarded-For), kecuali ip diberikan.
const tanya = (body, headers = {}) => fetch(base + "/chat", { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.1.${Math.floor(++nomorIp / 250)}.${nomorIp % 250}`, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

test("pertanyaan diteruskan ke layanan AI dengan kunci Bearer, jawaban dikembalikan", async () => {
  const res = await tanya({ pesan: "  Berapa harga print   hitam putih? " });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.jawaban, "Tarif A4 hitam putih mulai Rp334 per halaman.");
  assert.equal(json.intent, "tarif");
  assert.deepEqual(json.sumber, ["01_tarif_dan_pembulatan.md"]);
  assert.equal(catatan.length, 1);
  assert.equal(catatan[0].auth, "Bearer kunci-layanan-ai-uji");
  assert.equal(catatan[0].body.pesan, "Berapa harga print hitam putih?"); // spasi dirapikan
});

test("pesan kosong, bukan teks, atau terlalu panjang ditolak 400 tanpa memanggil layanan AI", async () => {
  for (const body of [{}, { pesan: "   " }, { pesan: 123 }, { pesan: "a".repeat(501) }, "[]"]) {
    const res = await tanya(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
    assert.ok((await res.json()).message);
  }
  assert.equal(catatan.length, 0);
});

test("JSON rusak ditolak 400", async () => {
  assert.equal((await tanya("{rusak")).status, 400);
});

test("layanan AI mati atau kunci salah: 503 dengan pesan aman, detail internal tidak bocor", async () => {
  balasan = { status: 401, body: { detail: "Kunci akses tidak valid. rahasia-internal" } };
  const res = await tanya({ pesan: "jam buka?" });
  assert.equal(res.status, 503);
  const { message } = await res.json();
  assert.equal(message, PESAN_CHAT.tidakTersedia);
  assert.ok(!message.includes("rahasia-internal"));
});

test("kuota harian Gemini habis (429 dari layanan): 429 pesan ramai", async () => {
  balasan = { status: 429, body: { detail: "Batas harian chatbot tercapai." } };
  const res = await tanya({ pesan: "jam buka?" });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).message, PESAN_CHAT.ramai);
});

test("indeks RAG belum siap (503) dan respons tanpa jawaban: 503", async () => {
  balasan = { status: 503, body: { detail: "Indeks RAG belum dibuat." } };
  assert.equal((await tanya({ pesan: "halo" })).status, 503);
  balasan = { status: 200, body: { intent: "x" } };
  const res = await tanya({ pesan: "halo" });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).message, PESAN_CHAT.tidakValid);
});

test("layanan AI terlalu lambat: 503 setelah batas waktu", async () => {
  balasan = { status: 200, tundaMs: 2500, body: { intent: "x", jawaban: "terlambat", sumber: [] } };
  const res = await tanya({ pesan: "halo" });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).message, PESAN_CHAT.tidakTersedia);
});

test("jawaban dan sumber dibatasi panjangnya", async () => {
  balasan = { status: 200, body: { intent: "faq", jawaban: "x".repeat(5000), sumber: ["a", "b", "c", "d", "e", "f", 7] } };
  const json = await (await tanya({ pesan: "halo" })).json();
  assert.equal(json.jawaban.length, 1500);
  assert.equal(json.sumber.length, 5);
});

test("mode tiruan (tanpa layanan AI): 503 chatbot belum aktif", async () => {
  await assert.rejects(tanyaChat("halo", { ...konfigurasiAnalisis({}), mode: "tiruan" }, { log: diam }), (e) => e.status === 503 && e.message === PESAN_CHAT.belumAktif);
});

test("validasiPesanChat membuang karakter kontrol", () => {
  assert.equal(validasiPesanChat({ pesan: "ha\u0000lo\u0007 \n dunia" }), "halo dunia");
});

test("pembatas: lebih dari BATAS_CHAT_PER_MENIT per IP ditolak 429 dengan Retry-After", async () => {
  const ip = { "X-Forwarded-For": "10.9.9.9" };
  // trust proxy = 1 membaca alamat dari X-Forwarded-For, jadi IP ini berbeda dari pengujian lain
  const kode = [];
  for (let i = 0; i < 8; i++) kode.push((await tanya({ pesan: "jam buka?" }, ip)).status);
  assert.deepEqual(kode.slice(0, 6), Array(6).fill(200));
  assert.deepEqual(kode.slice(6), [429, 429]);
  const res = await tanya({ pesan: "jam buka?" }, ip);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
});

test("riwayat: pertanyaan dan jawaban tersimpan per perangkat, perangkat lain tidak bisa melihat", async () => {
  const h = { "X-Client-Id": KLIEN };
  await tanya({ pesan: "Berapa harga print hitam putih?" }, h);
  balasan = { status: 200, body: { intent: "pemesanan_upload", jawaban: "Unggah PDF lewat halaman pemesanan.", sumber: ["03_cara_pesan_dan_upload.md"] } };
  await tanya({ pesan: "Cara upload file?" }, h);
  const milik = await (await fetch(base + "/chat/riwayat", { headers: h })).json();
  assert.deepEqual(milik.pesan.map((p) => p.peran), ["user", "bot", "user", "bot"]);
  assert.equal(milik.pesan[0].isi, "Berapa harga print hitam putih?");
  assert.equal(milik.pesan[3].intent, "pemesanan_upload");
  assert.deepEqual(milik.pesan[3].sumber, ["03_cara_pesan_dan_upload.md"]);
  const lain = await (await fetch(base + "/chat/riwayat", { headers: { "X-Client-Id": KLIEN_LAIN } })).json();
  assert.deepEqual(lain.pesan, []);
});

test("riwayat butuh X-Client-Id; tanpa header, tanya tetap dijawab tapi tidak disimpan", async () => {
  assert.equal((await fetch(base + "/chat/riwayat")).status, 400);
  assert.equal((await fetch(base + "/chat/riwayat", { method: "DELETE" })).status, 400);
  const sebelum = (await repo.listChat(KLIEN, 500)).length;
  assert.equal((await tanya({ pesan: "halo" })).status, 200);
  assert.equal((await repo.listChat(KLIEN, 500)).length, sebelum);
});

test("pertanyaan yang gagal dijawab tidak masuk riwayat; hapus riwayat hanya milik sendiri", async () => {
  const h = { "X-Client-Id": KLIEN };
  const sebelum = (await repo.listChat(KLIEN, 500)).length;
  balasan = { status: 503, body: { detail: "Indeks RAG belum dibuat." } };
  assert.equal((await tanya({ pesan: "harga?" }, h)).status, 503);
  assert.equal((await repo.listChat(KLIEN, 500)).length, sebelum);
  await repo.insertChat([{ client_id: KLIEN_LAIN, peran: "user", isi: "milik lain" }]);
  assert.equal((await fetch(base + "/chat/riwayat", { method: "DELETE", headers: h })).status, 204);
  assert.equal((await repo.listChat(KLIEN, 500)).length, 0);
  assert.equal((await repo.listChat(KLIEN_LAIN, 500)).length, 1);
});

test("riwayat dipangkas ke 200 pesan terbaru per perangkat", async () => {
  const rows = Array.from({ length: 230 }, (_, i) => ({ client_id: KLIEN, peran: i % 2 ? "bot" : "user", isi: `pesan ${i}` }));
  await repo.insertChat(rows);
  const semua = await repo.listChat(KLIEN, 500);
  assert.equal(semua.length, 200);
  assert.equal(semua.at(-1).isi, "pesan 229");
});
