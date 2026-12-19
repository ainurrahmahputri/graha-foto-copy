// Memastikan modul Storage memanggil API Supabase Storage dengan benar (klien tiruan).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buatStorageSupabase, StorageError } from "../src/repositories/storage.js";

function dbTiruan(hasil) {
  const log = [];
  const api = new Proxy({}, { get: (_t, m) => async (...args) => { log.push([m, ...args]); return hasil[m] ?? { data: null, error: null }; } });
  return { log, storage: { from: (b) => { log.push(["bucket", b]); return api; } } };
}

test("buatUrlUpload: signed upload URL dengan upsert", async () => {
  const db = dbTiruan({ createSignedUploadUrl: { data: { signedUrl: "https://u", token: "tok", path: "orders/A/0.pdf" }, error: null } });
  const r = await buatStorageSupabase(db, "order-files").buatUrlUpload("orders/A/0.pdf");
  assert.deepEqual(r, { signedUrl: "https://u", token: "tok", path: "orders/A/0.pdf" });
  assert.deepEqual(db.log, [["bucket", "order-files"], ["createSignedUploadUrl", "orders/A/0.pdf", { upsert: true }]]);
});

test("daftarObjek: mengambil ukuran dan tipe, mengabaikan placeholder folder", async () => {
  const db = dbTiruan({ list: { data: [
    { name: "0.pdf", metadata: { size: 1234, mimetype: "application/pdf" } },
    { name: ".emptyFolderPlaceholder", metadata: null },
  ], error: null } });
  const r = await buatStorageSupabase(db, "order-files").daftarObjek("orders/A");
  assert.deepEqual(r, [{ nama: "0.pdf", ukuran: 1234, mimetype: "application/pdf" }]);
  assert.deepEqual(db.log[1], ["list", "orders/A", { limit: 100 }]);
});

test("buatUrlUnduh: signed URL dengan nama unduhan asli", async () => {
  const db = dbTiruan({ createSignedUrl: { data: { signedUrl: "https://d" }, error: null } });
  assert.equal(await buatStorageSupabase(db, "order-files").buatUrlUnduh("orders/A/0.pdf", 300, "bab1.pdf"), "https://d");
  assert.deepEqual(db.log[1], ["createSignedUrl", "orders/A/0.pdf", 300, { download: "bab1.pdf" }]);
});

test("error Storage menjadi StorageError 500 (detail disembunyikan)", async () => {
  const db = dbTiruan({ list: { data: null, error: { message: "Bucket not found" } } });
  await assert.rejects(buatStorageSupabase(db, "x").daftarObjek("orders/A"), (e) => e instanceof StorageError && e.status === 500);
});

test("unduh dan hapus", async () => {
  const blob = new Blob([Buffer.from("%PDF-isi")]);
  const db = dbTiruan({ download: { data: blob, error: null } });
  const st = buatStorageSupabase(db, "order-files");
  assert.equal((await st.unduh("orders/A/0.pdf")).toString(), "%PDF-isi");
  await st.hapus(["orders/A/0.pdf", "orders/A/1.pdf"]);
  assert.deepEqual(db.log.filter((x) => x[0] !== "bucket"), [["download", "orders/A/0.pdf"], ["remove", ["orders/A/0.pdf", "orders/A/1.pdf"]]]);
  const kosong = dbTiruan({});
  await buatStorageSupabase(kosong, "x").hapus([]);
  assert.equal(kosong.log.length, 0);
});
