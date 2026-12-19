import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setRepo, setStorage } from "../src/repositories/index.js";
import { buatRepoMemori } from "./helpers/repo-memori.js";
import { hitungHarga } from "../src/services/harga.js";
import { gabungTarif } from "../src/services/hargaToko.js";
import { validasiAmbil } from "../src/services/jamAmbil.js";
import { normalisasiRespons } from "../src/services/klienAi.js";
import { signJwt } from "../src/utils/keamanan.js";

process.env.JWT_SECRET = "rahasia-jwt-untuk-pengujian-minimal-32-karakter";
const { hashPassword } = await import("../src/utils/keamanan.js");
process.env.ADMIN_PASSWORD_HASH = hashPassword("ujicoba123");
const repo = buatRepoMemori();
const terhapus = [];
let server, base, H;
before(async () => {
  const { default: app } = await import("../src/app.js");
  setRepo(repo); setStorage({ async hapus(p) { terhapus.push(...p); } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  H = { "Content-Type": "application/json", Authorization: "Bearer " + signJwt({ peran: "admin" }, process.env.JWT_SECRET) };
});
after(() => server.close());
const req = (m, p, body, headers = H) => fetch(base + p, { method: m, headers, body: body === undefined ? undefined : JSON.stringify(body) });

test("jilid dihitung per salinan", () => {
  const h = hitungHarga({ jenisKertas: "A4", halamanBw: 3, rangkap: 2, jilid: "spiral" }, gabungTarif(null));
  assert.equal(h.rincian.jilid, 14000);
  assert.equal(h.hargaEstimasi, 16000);
});
test("admin mengubah harga, GET /harga ikut berubah; publik tidak bisa mengubah", async () => {
  const awal = await (await req("GET", "/harga")).json();
  const baru = { ...awal, jilid: { staples: 2000, spiral: 9000 } };
  assert.equal((await req("PUT", "/harga", baru, { "Content-Type": "application/json" })).status, 401);
  assert.equal((await req("PUT", "/harga", baru)).status, 200);
  assert.equal((await (await req("GET", "/harga")).json()).jilid.spiral, 9000);
  assert.equal((await req("PUT", "/harga", { ...baru, laminating_per_lembar: -1 })).status, 400);
});
test("jam ambil: di luar jam buka atau sudah lewat ditolak", async () => {
  const kini = new Date("2026-12-16T03:00:00Z"); // 10.00 WIB
  assert.ok(await validasiAmbil(repo, "2026-12-16T14:00:00+07:00", kini));
  await assert.rejects(validasiAmbil(repo, "2026-12-16T23:30:00+07:00", kini), /Toko buka/);
  await assert.rejects(validasiAmbil(repo, "2026-12-16T09:00:00+07:00", kini), /lewat/);
});
test("saran dari layanan AI ikut terbaca", () => {
  assert.equal(normalisasiRespons({ total_halaman: 1, rincian: [], saran: " Siap dicetak. " }).saran, "Siap dicetak.");
});
test("stok hanya admin, tersimpan", async () => {
  assert.equal((await req("GET", "/stok", undefined, {})).status, 401);
  assert.equal((await req("PUT", "/stok", { items: [{ n: "Kertas A4", q: 5, min: 2 }] })).status, 200);
  assert.equal((await (await req("GET", "/stok")).json()).items[0].q, 5);
});
test("reset PIN oleh admin", async () => {
  const c = { "Content-Type": "application/json", "X-Client-Id": "3f2b9c1e-7a4d-4e8b-9c2f-1a2b3c4d5e6f" };
  await req("POST", "/akun/daftar", { noWa: "081200001111", pin: "111111" }, c);
  assert.equal((await req("POST", "/akun/reset", { noWa: "081200001111", pin: "222222" }, c)).status, 401);
  assert.equal((await req("POST", "/akun/reset", { noWa: "081200001111", pin: "222222" })).status, 200);
  assert.equal((await req("POST", "/akun/masuk", { noWa: "081200001111", pin: "222222" }, c)).status, 200);
});
test("hapus file lama hanya menyentuh pesanan selesai lebih dari 30 hari", async () => {
  const buat = async (code, hari) => {
    const o = await repo.insertOrder({ code, client_id: "x" });
    await repo.insertFiles([{ order_id: o.id, idx: 0, storage_path: code + ".pdf", upload_selesai: true }]);
    if (hari != null) await repo.updateOrder(o.id, { status: "selesai", selesai_at: new Date(Date.now() - hari * 864e5).toISOString() });
  };
  await buat("lama", 45); await buat("baru", 3); await buat("jalan", null);
  assert.equal((await (await req("POST", "/perawatan/file-lama", {})).json()).terhapus, 1);
  assert.deepEqual(terhapus, ["lama.pdf"]);
});
