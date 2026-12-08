import test from "node:test";
import assert from "node:assert/strict";
import { createAi } from "../src/ai.js";

const realFetch = globalThis.fetch;
const mockFetch = (fn) => { globalThis.fetch = fn; };
test.afterEach(() => { globalThis.fetch = realFetch; });

const reply = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => body });
const proof = { buffer: Buffer.from("x"), type: "image/jpeg", total: 24000 };

test("tanpa AI_URL: bukti dicek manual, harga null", async () => {
  const ai = createAi({ aiUrl: "" });
  assert.equal(ai.enabled, false);
  const r = await ai.checkProof(proof);
  assert.equal(r.ok, true);
  assert.equal(r.ai.manual, true);
  assert.equal(await ai.priceOrder({ order: { files: [] }, files: [] }), null);
});

test("bukti sesuai diterima", async () => {
  mockFetch(reply({ is_payment_proof: true, successful: true, amount: 24000, method: "QRIS", datetime: null, suspicious: false, note: "ok" }));
  const r = await createAi({ aiUrl: "http://ai" }).checkProof(proof);
  assert.equal(r.ok, true);
  assert.equal(r.ai.manual, false);
  assert.equal(r.ai.amount, 24000);
});

test("nominal beda ditolak dengan alasan", async () => {
  mockFetch(reply({ is_payment_proof: true, successful: true, amount: 20000, suspicious: false }));
  const r = await createAi({ aiUrl: "http://ai" }).checkProof(proof);
  assert.equal(r.ok, false);
  assert.match(r.reasons[0], /Rp 20\.000 tidak sama dengan total pesanan Rp 24\.000/);
});

test("bukan bukti, gagal, nominal kosong, mencurigakan ditolak", async () => {
  const ai = createAi({ aiUrl: "http://ai" });
  mockFetch(reply({ is_payment_proof: false }));
  assert.deepEqual((await ai.checkProof(proof)).reasons, ["Gambar tidak terbaca sebagai bukti pembayaran."]);
  mockFetch(reply({ is_payment_proof: true, successful: false, amount: 24000 }));
  assert.equal((await ai.checkProof(proof)).ok, false);
  mockFetch(reply({ is_payment_proof: true, successful: true, amount: null }));
  assert.equal((await ai.checkProof(proof)).ok, false);
  mockFetch(reply({ is_payment_proof: true, successful: true, amount: 24000, suspicious: true }));
  assert.equal((await ai.checkProof(proof)).ok, false);
});

test("AI mati, timeout, atau jawaban rusak: jangan tolak, cek manual", async () => {
  const ai = createAi({ aiUrl: "http://ai" });
  mockFetch(async () => { throw new Error("ECONNREFUSED"); });
  assert.equal((await ai.checkProof(proof)).ai.manual, true);
  mockFetch(reply({}, false));
  assert.equal((await ai.checkProof(proof)).ai.manual, true);
  mockFetch(reply("bukan objek"));
  assert.equal((await ai.checkProof(proof)).ai.manual, true);
});

test("timeout benar-benar memutus permintaan", async () => {
  mockFetch((url, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted")))));
  const t0 = Date.now();
  const r = await createAi({ aiUrl: "http://ai", timeoutMs: 50 }).checkProof(proof);
  assert.equal(r.ai.manual, true);
  assert.ok(Date.now() - t0 < 1000);
});

test("priceOrder: angka valid dipakai, selain itu null", async () => {
  const ai = createAi({ aiUrl: "http://ai" });
  const args = { order: { color: "bw", size: "A4", sides: "1", copies: 1, bind: "none", files: [{ name: "a.pdf", pages: 2 }] }, files: [{ buffer: Buffer.from("x"), type: "application/pdf", name: "a.pdf" }] };
  mockFetch(reply({ total: 3200.4 }));
  assert.equal(await ai.priceOrder(args), 3200);
  mockFetch(reply({ total: "abc" }));
  assert.equal(await ai.priceOrder(args), null);
  mockFetch(reply({ total: null }));
  assert.equal(await ai.priceOrder(args), null);
  mockFetch(reply({ total: -5 }));
  assert.equal(await ai.priceOrder(args), null);
  mockFetch(async () => { throw new Error("mati"); });
  assert.equal(await ai.priceOrder(args), null);
});
