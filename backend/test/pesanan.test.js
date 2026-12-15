import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buatRepoMemori } from "./helpers/repo-memori.js";
import { setRepo } from "../src/repositories/index.js";
import { hitungHarga, ringkasHalaman } from "../src/services/harga.js";
import { buatPesanan } from "../src/services/pesanan.js";
import { buatKode, tanggalWIB, POLA_KODE } from "../src/utils/kode.js";
import { analisisTiruan } from "../src/services/analisis.js";

const KUNCI = "kunci-admin-uji-1234567890";
const KLIEN_A = "0b6d1c3e-8f6a-4c1e-9b0a-1f2e3d4c5b6a";
const KLIEN_B = "7f1e2d3c-4b5a-4968-8776-655443322110";
let server, base, repo;

before(async () => {
  process.env.ADMIN_API_KEY = KUNCI;
  const { default: app } = await import("../src/app.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());
beforeEach(() => { repo = buatRepoMemori(); setRepo(repo); });

const pesananValid = (ubah = {}) => ({
  nama: "  Rina   Aulia ", noWa: "0812-3456-7890", jenisKertas: "A4", rangkap: 2, laminating: false,
  catatan: "jilid di kiri", berkas: [{ nama: "bab1.pdf", ukuran: 120331, jumlahHalaman: 12 }, { nama: "lampiran.PDF", ukuran: 50000, jumlahHalaman: 3 }],
  ...ubah,
});

async function api(method, path, { body, klien, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (klien) headers["X-Client-Id"] = klien;
  if (admin) headers.Authorization = `Bearer ${admin}`;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test("kode pesanan: format dan tanggal WIB", () => {
  assert.equal(tanggalWIB(new Date("2026-12-14T18:00:00Z")), "261215"); // 01.00 WIB tgl 15
  assert.equal(tanggalWIB(new Date("2026-12-14T16:59:00Z")), "261214"); // 23.59 WIB tgl 14
  const k = buatKode(new Date("2026-12-15T02:00:00Z"));
  assert.match(k, POLA_KODE);
  assert.doesNotMatch(k.slice(-4), /[IO01]/);
});

test("analisis tiruan deterministik dan dalam rentang 0-100", () => {
  const a = analisisTiruan({ storagePath: "orders/X/0.pdf", jumlahHalaman: 50 });
  assert.deepEqual(a, analisisTiruan({ storagePath: "orders/X/0.pdf", jumlahHalaman: 50 }));
  assert.equal(a.length, 50);
  assert.ok(a.every((h, i) => h.noHalaman === i + 1 && h.persenWarna >= 0 && h.persenWarna <= 100));
  assert.ok(a.some((h) => h.persenWarna === 0) && a.some((h) => h.persenWarna > 0));
});

test("POST /orders: pesanan valid dibuat, dianalisis, dan harganya sesuai modul harga", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const o = r.body;
  assert.match(o.code, POLA_KODE);
  assert.equal(o.nama, "Rina Aulia");
  assert.equal(o.noWa, "081234567890");
  assert.equal(o.status, "belum_selesai");
  assert.equal(o.statusAnalisis, "siap");
  assert.equal(o.totalHalaman, 15);
  assert.deepEqual(o.berkas.map((b) => [b.idx, b.nama, b.halaman.length]), [[0, "bab1.pdf", 12], [1, "lampiran.PDF", 3]]);
  // harga dihitung ulang dari hasil per halaman
  const persen = o.berkas.flatMap((b) => b.halaman.map((h) => h.persenWarna));
  const { halamanBw, halamanWarna } = ringkasHalaman(persen);
  const h = hitungHarga({ jenisKertas: "A4", halamanBw, halamanWarna, rangkap: 2, laminating: false });
  assert.equal(o.harga.estimasi, h.hargaEstimasi);
  assert.equal(o.harga.versiTarif, "v0-simulasi");
  for (const v of Object.values(o.harga.rincian)) assert.equal(v, Math.round(v * 100) / 100, "rincian dibulatkan 2 desimal");
  assert.equal(o.harga.tarifSimulasi, false);
  assert.equal(o.ringkasanHalaman.bw, halamanBw);
  assert.equal(o.catatanAdmin, undefined, "catatan admin tidak boleh terlihat pelanggan");
  assert.equal(repo._data.files[0].storage_path, `orders/${o.code}/0.pdf`);
});

test("POST /orders: kertas Legal ditandai tarif simulasi", async () => {
  const r = await api("POST", "/orders", { body: pesananValid({ jenisKertas: "Legal" }), klien: KLIEN_A });
  assert.equal(r.status, 201);
  assert.equal(r.body.harga.tarifSimulasi, true);
});

test("POST /orders: input tidak valid ditolak dengan pesan yang jelas", async () => {
  const kasus = [
    [{}, 400, /Nama wajib/],
    [pesananValid({ noWa: "08-12" }), 400, /WhatsApp/],
    [pesananValid({ jenisKertas: "F4" }), 400, /Pilihan: A4, Legal, Kertas Sertif/],
    [pesananValid({ rangkap: 0 }), 400, /rangkap/],
    [pesananValid({ laminating: "ya" }), 400, /laminating/],
    [pesananValid({ catatan: "x".repeat(501) }), 400, /Catatan/],
    [pesananValid({ berkas: [] }), 400, /1-20 berkas/],
    [pesananValid({ berkas: [{ nama: "foto.jpg", ukuran: 100, jumlahHalaman: 1 }] }), 400, /PDF/],
    [pesananValid({ berkas: [{ nama: "a.pdf", ukuran: 11 * 1024 * 1024, jumlahHalaman: 1 }] }), 413, /10 MB/],
    [pesananValid({ berkas: [{ nama: "a.pdf", ukuran: 100, jumlahHalaman: 0 }] }), 400, /halaman/],
  ];
  for (const [body, status, pola] of kasus) {
    const r = await api("POST", "/orders", { body, klien: KLIEN_A });
    assert.equal(r.status, status, JSON.stringify(body).slice(0, 80));
    assert.match(r.body.message, pola);
  }
  assert.equal(repo._data.orders.length, 0, "tidak ada pesanan tersimpan");
});

test("POST /orders: tanpa atau dengan X-Client-Id yang salah ditolak", async () => {
  for (const klien of [undefined, "abc", "12345678-1234-1234-1234-123456789012"]) {
    const r = await api("POST", "/orders", { body: pesananValid(), klien });
    assert.equal(r.status, 400);
    assert.match(r.body.message, /X-Client-Id/);
  }
});

test("POST /orders: kode bentrok dicoba ulang otomatis", async () => {
  repo = buatRepoMemori({ bentrokKode: 3 });
  setRepo(repo);
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  assert.equal(r.status, 201);
});

test("POST /orders: gagal menyimpan berkas tidak meninggalkan pesanan setengah jadi", async () => {
  repo = buatRepoMemori({ gagalInsertFiles: true });
  setRepo(repo);
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  assert.equal(r.status, 500);
  assert.equal(r.body.message, "Terjadi kesalahan di server.");
  assert.equal(repo._data.orders.length, 0);
});

test("analisis gagal: pesanan tetap tersimpan dengan status gagal dan tanpa harga", async () => {
  const o = await buatPesanan(repo, KLIEN_A, pesananValid(), { analisis: () => { throw new Error("layanan AI mati"); } });
  assert.equal(o.statusAnalisis, "gagal");
  assert.match(o.pesanAnalisis, /gagal/);
  assert.equal(o.harga, null);
});

test("GET /orders/mine dan GET /orders/:code: pelanggan hanya melihat pesanannya sendiri", async () => {
  const a1 = (await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A })).body;
  const a2 = (await api("POST", "/orders", { body: pesananValid({ nama: "Kedua" }), klien: KLIEN_A })).body;
  const b1 = (await api("POST", "/orders", { body: pesananValid({ nama: "Orang Lain" }), klien: KLIEN_B })).body;

  const mine = await api("GET", "/orders/mine", { klien: KLIEN_A });
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.map((o) => o.code), [a2.code, a1.code], "terbaru dulu, hanya milik A");
  assert.equal(mine.body[0].berkas[0].halaman, undefined, "daftar tidak memuat detail halaman");

  assert.equal((await api("GET", `/orders/${a1.code}`, { klien: KLIEN_A })).status, 200);
  const lain = await api("GET", `/orders/${b1.code}`, { klien: KLIEN_A });
  assert.equal(lain.status, 404, "pesanan orang lain = 404");
  assert.equal((await api("GET", "/orders/GM-000000-ZZZZ", { klien: KLIEN_A })).status, 404);
  assert.equal((await api("GET", "/orders/bukan-kode", { klien: KLIEN_A })).status, 404);
  assert.equal((await api("GET", `/orders/${a1.code}`)).status, 400, "tanpa X-Client-Id");
});

test("admin: tanpa kunci ditolak, dengan kunci bisa melihat semua", async () => {
  await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  const b = (await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_B })).body;

  assert.equal((await api("GET", "/orders")).status, 401);
  assert.equal((await api("GET", "/orders", { admin: "kunci-salah-kunci-salah" })).status, 401);
  const semua = await api("GET", "/orders", { admin: KUNCI });
  assert.equal(semua.status, 200);
  assert.equal(semua.body.total, 2);
  assert.equal(semua.body.data[0].catatanAdmin, null);

  const d = await api("GET", `/orders/${b.code}`, { admin: KUNCI });
  assert.equal(d.status, 200, "admin boleh melihat detail pesanan siapa pun");
  assert.ok(Array.isArray(d.body.berkas[0].halaman));

  assert.equal((await api("GET", "/orders?status=batal", { admin: KUNCI })).status, 400);
  assert.equal((await api("GET", "/orders?limit=500", { admin: KUNCI })).status, 400);
  const hal2 = await api("GET", "/orders?limit=1&offset=1", { admin: KUNCI });
  assert.equal(hal2.body.data.length, 1);
  assert.equal(hal2.body.total, 2);
});

test("PATCH /orders/:code: admin mengubah status, catatan, dan harga final", async () => {
  const o = (await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A })).body;
  assert.equal((await api("PATCH", `/orders/${o.code}`, { body: { status: "selesai" } })).status, 401);

  const s = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body: { status: "selesai", catatanAdmin: "Sudah diambil", hargaFinal: 12000 } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.status, "selesai");
  assert.ok(s.body.selesaiAt);
  assert.equal(s.body.catatanAdmin, "Sudah diambil");
  assert.equal(s.body.harga.final, 12000);

  const f = await api("GET", "/orders?status=selesai", { admin: KUNCI });
  assert.equal(f.body.total, 1);

  const balik = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body: { status: "belum_selesai" } });
  assert.equal(balik.body.status, "belum_selesai");
  assert.equal(balik.body.selesaiAt, null);

  const salah = [
    [{}, /Tidak ada perubahan/],
    [{ status: "batal" }, /Status harus/],
    [{ hargaEstimasi: 1 }, /tidak bisa diubah/],
    [{ hargaFinal: -5 }, /Harga final/],
    [{ catatanAdmin: "x".repeat(501) }, /Catatan admin/],
  ];
  for (const [body, pola] of salah) {
    const r = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body });
    assert.equal(r.status, 400);
    assert.match(r.body.message, pola);
  }
  assert.equal((await api("PATCH", "/orders/GM-000000-ZZZZ", { admin: KUNCI, body: { status: "selesai" } })).status, 404);
});

test("admin belum dikonfigurasi: 503 dengan petunjuk", async () => {
  const simpan = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = "pendek";
  try {
    const r = await api("GET", "/orders", { admin: "pendek" });
    assert.equal(r.status, 503);
    assert.match(r.body.message, /ADMIN_API_KEY/);
  } finally {
    process.env.ADMIN_API_KEY = simpan;
  }
});
