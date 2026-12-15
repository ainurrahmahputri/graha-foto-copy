import test from "node:test";
import assert from "node:assert/strict";
import { createService, HttpError } from "../src/service.js";
import { createMemoryRepo } from "../src/repo/memory.js";
import { hashPassword } from "../src/security.js";
import { calcTotal, mergeShop, SHOP0 } from "../src/pricing.js";

const manualAi = { manual: true, note: "AI sedang tidak tersedia, jadi admin yang akan cek buktimu." };
function setup(aiOver = {}) {
  const repo = createMemoryRepo();
  const ai = { enabled: false, checkProof: async () => ({ ok: true, ai: manualAi }), priceOrder: async () => null, ...aiOver };
  const config = { jwtSecret: "s".repeat(40), adminUser: "admin", adminPasswordHash: hashPassword("rahasia123"), aiTimeoutMs: 1000 };
  return { repo, ai, svc: createService({ repo, config, ai }) };
}
const data = (over = {}, n = 1) => ({
  name: "Rina Aulia", wa: "0812", color: "bw", size: "A4", sides: "1", copies: 1, bind: "none", pickup: "today", note: "",
  files: Array.from({ length: n }, (_, i) => ({ name: `a${i}.pdf`, pages: 3 })), ...over,
});
const file = (size = 10) => ({ buffer: Buffer.alloc(size, 1), originalname: "a.pdf", mimetype: "application/pdf" });
const img = { buffer: Buffer.alloc(20, 1), mimetype: "image/jpeg" };
const mk = (svc, over = {}, n = 1, cid = "cA") =>
  svc.createOrder({ clientId: cid, rawData: JSON.stringify(data(over, n)), files: Array.from({ length: n }, () => file()) });
const rejects = (p, status) => assert.rejects(p, (e) => e instanceof HttpError && e.status === status, `harus ditolak ${status}`);
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/* ---------- harga ---------- */
test("rumus harga sama dengan front end", () => {
  const files = [{ pages: 3 }, { pages: 9 }];
  assert.equal(calcTotal({ files, color: "bw", size: "A4", copies: 1, bind: "none" }, SHOP0).total, 12 * 500);
  assert.equal(calcTotal({ files, color: "color", size: "A3", copies: 2, bind: "spiral" }, SHOP0).total, 12 * 2 * 5000 + 7000 * 2);
});

test("mergeShop membersihkan input aneh", () => {
  const s = mergeShop({ name: "  Toko  ", mode: "ngawur", open: "99:99", prices: { bw: { A4: -5, F4: "700" }, color: null }, pay: { bank: [{ n: "BCA", no: 1, an: null }, { n: "" }] } });
  assert.equal(s.name, "Toko");
  assert.equal(s.mode, "auto");
  assert.equal(s.open, "08:00");
  assert.equal(s.prices.bw.A4, 500);
  assert.equal(s.prices.bw.F4, 700);
  assert.equal(s.prices.color.A4, 2000);
  assert.equal(s.pay.bank.length, 1);
  assert.equal(s.pay.bank[0].n, "BCA");
  assert.deepEqual(mergeShop(null), SHOP0);
});

/* ---------- pesanan pelanggan ---------- */
test("buat pesanan tanpa AI: langsung draft dengan total dari server", async () => {
  const { svc } = setup();
  const o = await mk(svc);
  assert.match(o.code, /^GFC-\d{6}-[A-Z2-9]{4}$/);
  assert.equal(o.status, "draft");
  assert.equal(o.total, 1500);
  assert.equal(o.pages, 3);
  assert.equal(o.clientId, undefined, "clientId tidak boleh bocor");
  assert.ok(o.pickupLabel);
  assert.equal(o.files[0].type, "application/pdf");
});

test("total tidak bisa dipalsukan dari browser", async () => {
  const { svc } = setup();
  const o = await mk(svc, { total: 1, price: 1, status: "dikonfirmasi", clientId: "x" });
  assert.equal(o.total, 1500);
  assert.equal(o.status, "draft");
});

test("harga mengikuti tarif toko yang diubah admin", async () => {
  const { svc } = setup();
  await svc.saveShop({ prices: { bw: { A4: 1000 } } });
  assert.equal((await mk(svc)).total, 3000);
  const c = await svc.getConfig();
  assert.equal(c.shop.prices.bw.F4, 600);
});

test("validasi input pesanan", async () => {
  const { svc } = setup();
  const bad = (over) => mk(svc, over);
  await rejects(bad({ name: "  " }), 400);
  await rejects(bad({ color: "merah" }), 400);
  await rejects(bad({ size: "A5" }), 400);
  await rejects(bad({ sides: "3" }), 400);
  await rejects(bad({ bind: "lem" }), 400);
  await rejects(bad({ pickup: "lusa" }), 400);
  await rejects(bad({ copies: 0 }), 400);
  await rejects(bad({ copies: 1.5 }), 400);
  await rejects(bad({ copies: 1000 }), 400);
  await rejects(bad({ files: [{ name: "a.pdf", pages: 0 }] }), 400);
  await rejects(bad({ files: [{ name: "a.pdf", pages: 99999 }] }), 400);
  await rejects(bad({ files: [{ name: "a.exe", pages: 1 }] }), 400);
  await rejects(svc.createOrder({ clientId: "", rawData: JSON.stringify(data()), files: [file()] }), 400);
  await rejects(svc.createOrder({ clientId: "c", rawData: "{bukan json", files: [file()] }), 400);
  await rejects(svc.createOrder({ clientId: "c", rawData: JSON.stringify(data({}, 2)), files: [file()] }), 400);
  await rejects(svc.createOrder({ clientId: "c", rawData: JSON.stringify(data({ files: [] })), files: [] }), 400);
});

test("batas ukuran berkas: dokumen 2,5 MB, gambar lebih longgar", async () => {
  const { svc } = setup();
  const big = (name, size) => svc.createOrder({ clientId: "c", rawData: JSON.stringify(data({ files: [{ name, pages: 1 }] })), files: [{ buffer: Buffer.alloc(size), originalname: name }] });
  await rejects(big("a.pdf", 2.6 * 1024 * 1024), 413);
  assert.equal((await big("a.pdf", 2.4 * 1024 * 1024)).status, "draft");
  assert.equal((await big("foto.jpg", 3 * 1024 * 1024)).status, "draft");
});

test("jenis berkas ditentukan dari ekstensi, bukan dari kiriman browser", async () => {
  const { svc } = setup();
  const o = await svc.createOrder({ clientId: "c", rawData: JSON.stringify(data({ files: [{ name: "x.pdf", pages: 1 }] })), files: [{ buffer: Buffer.alloc(5), originalname: "x.pdf", mimetype: "text/html" }] });
  assert.equal(o.files[0].type, "application/pdf");
});

test("pelanggan hanya melihat pesanannya sendiri", async () => {
  const { svc } = setup();
  await mk(svc, {}, 1, "cA");
  await mk(svc, {}, 1, "cA");
  await mk(svc, {}, 1, "cB");
  assert.equal((await svc.myOrders("cA")).length, 2);
  assert.equal((await svc.myOrders("cB")).length, 1);
  assert.deepEqual(await svc.myOrders("cZ"), []);
  assert.deepEqual(await svc.myOrders(""), []);
  assert.ok((await svc.myOrders("cA")).every((o) => o.clientId === undefined));
});

/* ---------- bukti bayar ---------- */
test("bukti bayar: AI mati -> menunggu dengan ai.manual", async () => {
  const { svc } = setup();
  const o = await mk(svc);
  const u = await svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: img });
  assert.equal(u.status, "menunggu");
  assert.equal(u.payMethod, "qris");
  assert.equal(u.hasProof, true);
  assert.equal(u.ai.manual, true);
  assert.ok(u.paidAt);
  assert.equal(u.clientId, undefined);
});

test("bukti bayar: milik orang lain, ganda, atau input salah ditolak", async () => {
  const { svc } = setup();
  const o = await mk(svc);
  await rejects(svc.sendProof({ code: o.code, clientId: "cB", method: "qris", file: img }), 403);
  await rejects(svc.sendProof({ code: o.code, clientId: "", method: "qris", file: img }), 403);
  await rejects(svc.sendProof({ code: "GFC-NOPE", clientId: "cA", method: "qris", file: img }), 404);
  await rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "cash", file: img }), 400);
  await rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: undefined }), 400);
  await rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: { buffer: Buffer.alloc(5), mimetype: "text/html" } }), 400);
  await rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: { buffer: Buffer.alloc(6 * 1024 * 1024), mimetype: "image/png" } }), 413);
  await svc.sendProof({ code: o.code, clientId: "cA", method: "bank", file: img });
  await rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "bank", file: img }), 409);
});

test("bukti ditolak AI: 422 dengan alasan, pesanan tetap draft, bukti tidak tersimpan", async () => {
  const { svc } = setup({ checkProof: async () => ({ ok: false, reasons: ["Nominal salah."] }) });
  const o = await mk(svc);
  await assert.rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: img }), (e) => {
    assert.equal(e.status, 422);
    assert.deepEqual(e.extra.reasons, ["Nominal salah."]);
    assert.equal(e.message, "Bukti belum sesuai");
    return true;
  });
  assert.equal((await svc.listOrders())[0].status, "draft");
  await rejects(svc.getProof(o.code), 404);
});

/* ---------- harga lewat AI (status "menghitung") ---------- */
test("dengan AI: menghitung dulu, lalu draft dengan harga dari AI", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { svc } = setup({ enabled: true, priceOrder: async () => { await gate; return 4200; } });
  const o = await mk(svc);
  assert.equal(o.status, "menghitung");
  assert.equal(o.total, null);
  await rejects(svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: img }), 409); // harga belum siap
  release();
  await wait();
  const [now] = await svc.myOrders("cA");
  assert.equal(now.status, "draft");
  assert.equal(now.total, 4200);
});

test("AI gagal memberi harga: pakai tarif tetap", async () => {
  const { svc } = setup({ enabled: true, priceOrder: async () => null });
  await mk(svc);
  await wait();
  const [o] = await svc.myOrders("cA");
  assert.equal(o.status, "draft");
  assert.equal(o.total, 1500);
});

test("AI melempar error: tetap pakai tarif tetap", async () => {
  const { svc } = setup({ enabled: true, priceOrder: async () => { throw new Error("meledak"); } });
  await mk(svc);
  await wait();
  assert.equal((await svc.myOrders("cA"))[0].total, 1500);
});

test("recoverStuck memberi harga pada pesanan yang tersangkut", async () => {
  const { svc, repo } = setup({ enabled: true, priceOrder: () => new Promise(() => {}) });
  const o = await mk(svc);
  assert.equal(await svc.recoverStuck(), 0, "yang baru dibuat belum dianggap tersangkut");
  await repo.updateOrder(o.code, { createdAt: Date.now() - 60_000 });
  assert.equal(await svc.recoverStuck(), 1);
  const [now] = await svc.myOrders("cA");
  assert.equal(now.status, "draft");
  assert.equal(now.total, 1500);
});

/* ---------- admin ---------- */
test("login admin", async () => {
  const { svc } = setup();
  const { token } = svc.login("admin", "rahasia123");
  assert.ok(svc.verifyAdmin(token));
  assert.equal(svc.verifyAdmin(token + "x"), null);
  assert.equal(svc.verifyAdmin(undefined), null);
  for (const [u, p] of [["admin", "salah"], ["bukan", "rahasia123"], ["", ""], [undefined, undefined]])
    assert.throws(() => svc.login(u, p), (e) => e.status === 401);
});

test("alur status admin dan catatan waktu", async () => {
  const { svc } = setup();
  const o = await mk(svc);
  await svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: img });
  const a = await svc.updateOrder(o.code, { status: "dikonfirmasi" });
  assert.equal(a.status, "dikonfirmasi");
  assert.ok(a.dikonfirmasiAt);
  await rejects(svc.updateOrder(o.code, { status: "siap" }), 409); // lompat
  await rejects(svc.updateOrder(o.code, { status: "menunggu" }), 409); // mundur
  const b = await svc.updateOrder(o.code, { status: "dicetak", adminNote: "  sebentar  " });
  assert.equal(b.adminNote, "sebentar");
  assert.equal((await svc.updateOrder(o.code, { status: "siap" })).status, "siap");
  assert.equal((await svc.updateOrder(o.code, { status: "selesai" })).status, "selesai");
  await rejects(svc.updateOrder(o.code, { status: "ditolak" }), 409); // sudah selesai
});

test("admin bisa menolak sebelum selesai, validasi perubahan", async () => {
  const { svc } = setup();
  const o = await mk(svc);
  await rejects(svc.updateOrder(o.code, { status: "ngawur" }), 400);
  await rejects(svc.updateOrder(o.code, {}), 400);
  await rejects(svc.updateOrder(o.code, { adminNote: 5 }), 400);
  await rejects(svc.updateOrder("GFC-NOPE", { status: "ditolak" }), 404);
  const r = await svc.updateOrder(o.code, { status: "ditolak", adminNote: "File rusak" });
  assert.equal(r.status, "ditolak");
  assert.equal(r.adminNote, "File rusak");
  assert.ok(r.ditolakAt);
});

test("daftar pesanan admin dan filter status", async () => {
  const { svc } = setup();
  const a = await mk(svc);
  await mk(svc);
  await svc.sendProof({ code: a.code, clientId: "cA", method: "qris", file: img });
  assert.equal((await svc.listOrders()).length, 2);
  assert.equal((await svc.listOrders("menunggu")).length, 1);
  assert.equal((await svc.listOrders("draft")).length, 1);
  await rejects(svc.listOrders("ngawur"), 400);
  assert.ok((await svc.listOrders()).every((o) => o.clientId === undefined));
});

test("admin mengambil berkas dan bukti", async () => {
  const { svc } = setup();
  const o = await mk(svc);
  const f = await svc.getFile(o.code, 0);
  assert.equal(f.type, "application/pdf");
  assert.equal(f.buffer.length, 10);
  await rejects(svc.getFile(o.code, 5), 404);
  await rejects(svc.getFile(o.code, NaN), 404);
  await rejects(svc.getFile(o.code, -1), 404);
  await rejects(svc.getFile("GFC-NOPE", 0), 404);
  await rejects(svc.getProof(o.code), 404);
  await svc.sendProof({ code: o.code, clientId: "cA", method: "qris", file: img });
  assert.equal((await svc.getProof(o.code)).type, "image/jpeg");
});

/* ---------- toko, stok, keuangan ---------- */
test("foto dan QRIS toko", async () => {
  const { svc } = setup();
  assert.equal((await svc.getConfig()).photoUrl, null);
  await svc.setAsset("photo", { buffer: Buffer.from("x"), mimetype: "image/png" });
  assert.match((await svc.getConfig()).photoUrl, /^data:image\/png;base64,/);
  await svc.clearAsset("photo");
  assert.equal((await svc.getConfig()).photoUrl, null);
  await rejects(svc.setAsset("qris", undefined), 400);
  await rejects(svc.setAsset("qris", { buffer: Buffer.from("x"), mimetype: "image/svg+xml" }), 400);
});

test("stok: null kalau belum pernah disimpan, lalu dibersihkan saat disimpan", async () => {
  const { svc } = setup();
  assert.equal(await svc.getInventory(), null);
  const saved = await svc.saveInventory({ items: [{ n: " Kertas A4 ", q: "10", min: -3 }, { n: "Toner", q: 2.6, min: 1 }] });
  assert.deepEqual(saved, [{ n: "Kertas A4", q: 10, min: 0 }, { n: "Toner", q: 3, min: 1 }]);
  assert.deepEqual(await svc.getInventory(), saved);
  await rejects(svc.saveInventory({ items: [{ n: "", q: 1, min: 1 }] }), 400);
  await rejects(svc.saveInventory({ items: "bukan array" }), 400);
  await rejects(svc.saveInventory(undefined), 400);
});

test("pengeluaran: tambah, lihat, hapus", async () => {
  const { svc } = setup();
  const e = await svc.addExpense({ d: "2026-12-01", n: "Beli toner", amt: 250000 });
  await svc.addExpense({ d: "2026-12-05", n: "Listrik", amt: "100000.4" });
  const list = await svc.listExpenses();
  assert.equal(list.length, 2);
  assert.equal(list[0].d, "2026-12-05", "terbaru dulu");
  assert.equal(list[0].amt, 100000);
  await rejects(svc.addExpense({ d: "1/12/2026", n: "x", amt: 1 }), 400);
  await rejects(svc.addExpense({ d: "2026-13-45", n: "x", amt: 1 }), 400);
  await rejects(svc.addExpense({ d: "2026-12-01", n: "", amt: 1 }), 400);
  await rejects(svc.addExpense({ d: "2026-12-01", n: "x", amt: -1 }), 400);
  await rejects(svc.addExpense({ d: "2026-12-01", n: "x", amt: "abc" }), 400);
  await svc.deleteExpense(e.id);
  assert.equal((await svc.listExpenses()).length, 1);
  await rejects(svc.deleteExpense(e.id), 404);
  await rejects(svc.deleteExpense("bukan-uuid"), 404);
});
