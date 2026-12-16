// Memastikan repo Supabase menyusun kueri yang benar, memakai klien tiruan yang mencatat setiap panggilan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buatRepoSupabase, RepoError } from "../src/repositories/supabase.js";

function klienTiruan(hasil = { data: [], error: null, count: 0 }) {
  const log = [];
  const builder = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") return (ok, gagal) => Promise.resolve(hasil).then(ok, gagal);
      return (...args) => { log.push([prop, ...args]); return builder; };
    },
  });
  return { log, from: (tabel) => { log.push(["from", tabel]); return builder; } };
}

test("getByCode: memuat berkas dan halaman dalam satu kueri", async () => {
  const db = klienTiruan({ data: null, error: null });
  await buatRepoSupabase(db).getByCode("GM-261215-K7QX");
  assert.deepEqual(db.log[0], ["from", "orders"]);
  assert.match(db.log[1][1], /order_files\(.*order_pages\(no_halaman, persen_warna, kelas_warna, confidence\)\)/);
  assert.deepEqual(db.log[2], ["eq", "code", "GM-261215-K7QX"]);
  assert.deepEqual(db.log[3], ["maybeSingle"]);
});

test("list: filter status, urutan terbaru, dan paginasi", async () => {
  const db = klienTiruan({ data: [{ id: 1 }], error: null, count: 7 });
  const r = await buatRepoSupabase(db).list({ status: "selesai", limit: 10, offset: 20 });
  assert.deepEqual(r, { data: [{ id: 1 }], total: 7 });
  assert.deepEqual(db.log[1][2], { count: "exact" });
  assert.deepEqual(db.log.slice(2), [["eq", "status", "selesai"], ["order", "created_at", { ascending: false }], ["range", 20, 29]]);
});

test("listByClient dan updateOrder", async () => {
  const db = klienTiruan({ data: [], error: null });
  const repo = buatRepoSupabase(db);
  await repo.listByClient("abc", 50);
  assert.deepEqual(db.log.slice(2), [["eq", "client_id", "abc"], ["order", "created_at", { ascending: false }], ["limit", 50]]);
  db.log.length = 0;
  await repo.updateOrder("id-1", { status: "selesai" });
  assert.deepEqual(db.log, [["from", "orders"], ["update", { status: "selesai" }], ["eq", "id", "id-1"], ["select"], ["single"]]);
});

test("insertPages kosong tidak memanggil database", async () => {
  const db = klienTiruan();
  await buatRepoSupabase(db).insertPages([]);
  assert.equal(db.log.length, 0);
});

test("error Supabase diteruskan dengan kode aslinya (untuk retry kode bentrok)", async () => {
  const db = klienTiruan({ data: null, error: { code: "23505", message: "duplicate key value" } });
  await assert.rejects(buatRepoSupabase(db).insertOrder({}), (e) => e instanceof RepoError && e.code === "23505" && e.status === 500);
});

test("updateFile dan ubahStatusAnalisisJika (kunci status bersyarat)", async () => {
  const db = klienTiruan({ data: null, error: null });
  const repo = buatRepoSupabase(db);
  await repo.updateFile("f-1", { upload_selesai: true });
  assert.deepEqual(db.log.slice(0, 3), [["from", "order_files"], ["update", { upload_selesai: true }], ["eq", "id", "f-1"]]);
  db.log.length = 0;
  assert.equal(await repo.ubahStatusAnalisisJika("o-1", "menunggu_upload", "dihitung"), null);
  assert.deepEqual(db.log, [["from", "orders"], ["update", { status_analisis: "dihitung", pesan_analisis: null }],
    ["eq", "id", "o-1"], ["eq", "status_analisis", "menunggu_upload"], ["select"], ["maybeSingle"]]);
});

test("deletePagesForFiles dan listByStatusAnalisis (pemulihan & pembersihan)", async () => {
  const db = klienTiruan({ data: [], error: null });
  const repo = buatRepoSupabase(db);
  await repo.deletePagesForFiles(["f1", "f2"]);
  assert.deepEqual(db.log, [["from", "order_pages"], ["delete"], ["in", "file_id", ["f1", "f2"]]]);
  db.log.length = 0;
  await repo.deletePagesForFiles([]);
  assert.equal(db.log.length, 0, "daftar kosong tidak memanggil database");
  await repo.listByStatusAnalisis("dihitung", { sebelum: "2026-12-15T00:00:00Z" });
  assert.deepEqual(db.log.slice(2), [["eq", "status_analisis", "dihitung"], ["lt", "updated_at", "2026-12-15T00:00:00Z"],
    ["order", "created_at", { ascending: true }], ["limit", 100]]);
});
