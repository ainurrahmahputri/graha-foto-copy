import { test } from "node:test";
import assert from "node:assert/strict";
import { buatClient, cekDatabase, supabaseTerkonfigurasi, DatabaseError } from "../src/config/supabase.js";

test("tanpa konfigurasi: DatabaseError 503 dengan pesan yang jelas", () => {
  assert.equal(supabaseTerkonfigurasi({}), false);
  assert.throws(() => buatClient({}), (e) => e instanceof DatabaseError && e.status === 503 && /SUPABASE_URL/.test(e.message));
  assert.throws(() => buatClient({ SUPABASE_URL: "https://x.supabase.co" }), DatabaseError);
});

test("URL tidak valid ditolak", () => {
  assert.throws(() => buatClient({ SUPABASE_URL: "bukan-url", SUPABASE_SERVICE_ROLE_KEY: "k" }), /tidak valid/);
  assert.throws(() => buatClient({ SUPABASE_URL: "ftp://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" }), /tidak valid/);
});

test("konfigurasi lengkap: klien dibuat tanpa langsung terhubung", () => {
  const env = { SUPABASE_URL: "https://contoh.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "kunci-uji" };
  assert.equal(supabaseTerkonfigurasi(env), true);
  assert.equal(typeof buatClient(env).from, "function");
});

// Klien tiruan untuk menguji cekDatabase tanpa jaringan
const tiruan = (error) => ({ from: () => ({ select: async () => ({ error }) }) });

test("cekDatabase: terhubung", async () => {
  assert.deepEqual(await cekDatabase(tiruan(null)), { status: "ok", database: "terhubung" });
});

test("cekDatabase: tabel belum dibuat", async () => {
  for (const code of ["42P01", "PGRST205"]) {
    await assert.rejects(cekDatabase(tiruan({ code })), (e) => e.status === 503 && /schema\.sql/.test(e.message));
  }
});

test("cekDatabase: gagal terhubung", async () => {
  await assert.rejects(cekDatabase(tiruan({ code: "ECONNREFUSED", message: "fetch failed" })), (e) => e.status === 503 && /tidak bisa dihubungi/.test(e.message));
});

test("GET /api/health/db tanpa konfigurasi membalas 503", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { default: app } = await import("../src/app.js");
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/health/db`);
    assert.equal(res.status, 503);
    assert.match((await res.json()).message, /belum dikonfigurasi/);
  } finally {
    server.close();
  }
});
