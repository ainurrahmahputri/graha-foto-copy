/* Mode warna (auto / paksa hitam putih) dan rincian harga per berkas. */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buatRepoMemori } from "./helpers/repo-memori.js";
import { buatStorageMemori } from "./helpers/storage-memori.js";
import { setRepo, setStorage } from "../src/repositories/index.js";
import { konfirmasiUpload, prosesAnalisis } from "../src/services/pesanan.js";
import { getAntrian } from "../src/services/analisisLatar.js";
import { hashPassword } from "../src/utils/keamanan.js";

const KLIEN = "0b6d1c3e-8f6a-4c1e-9b0a-1f2e3d4c5b6a";
let server, base, repo, storage;

before(async () => {
  process.env.JWT_SECRET = "rahasia-jwt-untuk-pengujian-minimal-32-karakter";
  process.env.ADMIN_USER = "admin";
  process.env.ADMIN_PASSWORD_HASH = hashPassword("password-admin-uji");
  process.env.BATAS_PESANAN_PER_MENIT = "100000";
  const { default: app } = await import("../src/app.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());
beforeEach(async () => {
  await getAntrian().tunggu();
  repo = buatRepoMemori(); setRepo(repo);
  storage = buatStorageMemori(); setStorage(storage);
});

const badan = (ubah = {}) => ({
  nama: "Rina", noWa: "081234567890", jenisKertas: "A4", rangkap: 2, laminating: false,
  berkas: [{ nama: "a.pdf", ukuran: 5000, jumlahHalaman: 3 }, { nama: "b.pdf", ukuran: 5000, jumlahHalaman: 2 }],
  ...ubah,
});
async function kirim(path, body) {
  const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": KLIEN }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
/* Model tetap memberi kelas 30 untuk semua halaman, kecuali halaman 1 tiap berkas (hitam putih). */
const model = ({ file }) => ({
  jumlahHalaman: file.jumlah_halaman,
  halaman: Array.from({ length: file.jumlah_halaman }, (_, i) => ({ noHalaman: i + 1, persenWarna: i === 0 ? 0 : 20, kelasWarna: i === 0 ? 0 : 30 })),
});
async function pesan(b) {
  const r = await kirim("/orders", b);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  for (const u of r.body.upload) storage.unggah(u.path);
  return konfirmasiUpload(repo, storage, r.body.code, KLIEN, { jadwalkan: (c) => prosesAnalisis(repo, storage, c, { analisis: model, log: {} }) });
}

test("mode warna bawaan = auto: warna dari model dipakai, tersimpan di pesanan", async () => {
  const o = await pesan(badan());
  assert.equal(o.modeWarna, "auto");
  assert.deepEqual(o.ringkasanHalaman, { bw: 2, warna: { 30: 3 } });
  // (2 x 1000/3 + 3 x 600) x 2 rangkap = 4.933,33 -> Rp5.000
  assert.equal(o.harga.estimasi, 5000);
});

test("mode warna bw: semua halaman dihitung hitam putih, analisis warna tetap tersimpan", async () => {
  const o = await pesan(badan({ modeWarna: "bw" }));
  assert.equal(o.modeWarna, "bw");
  assert.deepEqual(o.ringkasanHalaman, { bw: 2, warna: { 30: 3 } }, "hasil analisis AI tidak diubah");
  // 5 halaman x 1000/3 x 2 rangkap = 3.333 -> Rp4.000
  assert.equal(o.harga.estimasi, 4000);
  assert.equal(o.harga.rincian.cetakWarna, 0);
});

test("mode warna selain auto/bw ditolak", async () => {
  const r = await kirim("/orders", badan({ modeWarna: "merah" }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /mode warna/i);
});

test("rincian per berkas: jumlah halaman, pembagian warna, dan harga sebelum pembulatan", async () => {
  const o = await pesan(badan());
  assert.equal(o.harga.perBerkas.length, 2);
  const [a, b] = o.harga.perBerkas;
  assert.deepEqual([a.nama, a.halaman, a.bw, a.warna], ["a.pdf", 3, 1, { 30: 2 }]);
  assert.deepEqual([b.nama, b.halaman, b.bw, b.warna], ["b.pdf", 2, 1, { 30: 1 }]);
  // a: (1000/3 + 2 x 600) x 2 = 3.066,67 ; b: (1000/3 + 600) x 2 = 1.866,67
  assert.equal(a.harga, 3066.67);
  assert.equal(b.harga, 1866.67);
  assert.ok(Math.abs(a.harga + b.harga - o.harga.mentah) < 0.02, "jumlah per berkas = harga mentah pesanan");
  assert.ok(!("perBerkas" in o.harga.rincian), "bentuk rincian lama tidak berubah");
});

test("pesanan lama tanpa mode_warna dan tanpa perBerkas tetap terbaca", async () => {
  const r = await kirim("/orders", badan());
  const baris = repo._data.orders.find((x) => x.code === r.body.code);
  delete baris.mode_warna;
  const res = await fetch(`${base}/orders/${r.body.code}`, { headers: { "X-Client-Id": KLIEN } });
  const o = await res.json();
  assert.equal(o.modeWarna, "auto");
  assert.equal(o.harga, null);
});
