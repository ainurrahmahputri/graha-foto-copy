import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buatRepoMemori } from "./helpers/repo-memori.js";
import { buatStorageMemori } from "./helpers/storage-memori.js";
import { setRepo, setStorage } from "../src/repositories/index.js";
import { hitungHarga, ringkasHalaman } from "../src/services/harga.js";
import { konfirmasiUpload, prosesAnalisis } from "../src/services/pesanan.js";
import { getAntrian } from "../src/services/analisisLatar.js";
import { buatKode, tanggalWIB, POLA_KODE } from "../src/utils/kode.js";
import { analisisTiruan } from "../src/services/analisis.js";

import { hashPassword } from "../src/utils/keamanan.js";
let KUNCI; // token JWT admin, didapat lewat POST /auth/login
const KLIEN_A = "0b6d1c3e-8f6a-4c1e-9b0a-1f2e3d4c5b6a";
const KLIEN_B = "7f1e2d3c-4b5a-4968-8776-655443322110";
let server, base, repo, storage;

before(async () => {
  process.env.JWT_SECRET = "rahasia-jwt-untuk-pengujian-minimal-32-karakter";
  process.env.ADMIN_USER = "admin";
  process.env.ADMIN_PASSWORD_HASH = hashPassword("password-admin-uji");
  process.env.BATAS_PESANAN_PER_MENIT = "100000"; // pembatas diuji terpisah di auth.test.js
  const { default: app } = await import("../src/app.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  const r = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "admin", password: "password-admin-uji" }) });
  KUNCI = (await r.json()).token;
});
after(() => server.close());
beforeEach(async () => {
  await getAntrian().tunggu(); // analisis latar dari tes sebelumnya selesai dulu
  repo = buatRepoMemori(); setRepo(repo);
  storage = buatStorageMemori(); setStorage(storage);
});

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

/** Alur lengkap: buat pesanan -> unggah semua berkas (tiruan) -> konfirmasi -> tunggu analisis latar. */
async function pesanLengkap(body = pesananValid(), klien = KLIEN_A) {
  const r = await api("POST", "/orders", { body, klien });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  for (const u of r.body.upload) storage.unggah(u.path, 1000 + u.idx);
  const k = await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien });
  assert.equal(k.status, 202, JSON.stringify(k.body));
  assert.equal(k.body.statusAnalisis, "dihitung");
  await getAntrian().tunggu();
  const d = await api("GET", `/orders/${r.body.code}`, { klien });
  assert.equal(d.status, 200);
  return d.body;
}

/** Konfirmasi dengan analisis tertentu, dijalankan langsung (tanpa antrian) agar hasilnya bisa diperiksa. */
async function konfirmasiSinkron(code, analisis, klien = KLIEN_A) {
  return konfirmasiUpload(repo, storage, code, klien, { jadwalkan: (c) => prosesAnalisis(repo, storage, c, { analisis, log: {} }) });
}

// ---------------- dasar ----------------

test("kode pesanan: format dan tanggal WIB", () => {
  assert.equal(tanggalWIB(new Date("2026-12-14T18:00:00Z")), "261215");
  assert.equal(tanggalWIB(new Date("2026-12-14T16:59:00Z")), "261214");
  const k = buatKode(new Date("2026-12-15T02:00:00Z"));
  assert.match(k, POLA_KODE);
  assert.doesNotMatch(k.slice(-4), /[IO01]/);
});

test("analisis tiruan deterministik dan dalam rentang 0-100", () => {
  const a = analisisTiruan({ storagePath: "orders/X/0.pdf", jumlahHalaman: 50 });
  assert.deepEqual(a, analisisTiruan({ storagePath: "orders/X/0.pdf", jumlahHalaman: 50 }));
  assert.ok(a.every((h, i) => h.noHalaman === i + 1 && h.persenWarna >= 0 && h.persenWarna <= 100));
  assert.ok(a.some((h) => h.persenWarna === 0) && a.some((h) => h.persenWarna > 0));
});

// ---------------- Tahap 6: buat pesanan + signed upload URL ----------------

test("POST /orders: pesanan dicatat menunggu upload dan membalas signed URL per berkas", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const o = r.body;
  assert.match(o.code, POLA_KODE);
  assert.equal(o.nama, "Rina Aulia");
  assert.equal(o.noWa, "081234567890");
  assert.equal(o.statusAnalisis, "menunggu_upload");
  assert.equal(o.harga, null);
  assert.equal(o.uploadBerlakuMenit, 120);
  assert.deepEqual(o.upload.map((u) => [u.idx, u.nama, u.path]), [
    [0, "bab1.pdf", `orders/${o.code}/0.pdf`],
    [1, "lampiran.PDF", `orders/${o.code}/1.pdf`],
  ]);
  assert.ok(o.upload.every((u) => u.signedUrl.startsWith("https://") && u.token));
  assert.equal(o.catatanAdmin, undefined, "catatan admin tidak boleh terlihat pelanggan");
});

test("alur lengkap: unggah + konfirmasi -> dianalisis dan harganya sesuai modul harga", async () => {
  const o = await pesanLengkap();
  assert.equal(o.statusAnalisis, "siap");
  assert.ok(o.berkas.every((b) => b.uploadSelesai));
  assert.deepEqual(o.berkas.map((b) => b.ukuran), [1000, 1001], "ukuran diambil dari Storage, bukan dari klien");
  assert.deepEqual(o.berkas.map((b) => b.halaman.length), [12, 3]);
  const persen = o.berkas.flatMap((b) => b.halaman.map((h) => h.persenWarna));
  const { halamanBw, halamanWarna } = ringkasHalaman(persen);
  const h = hitungHarga({ jenisKertas: "A4", halamanBw, halamanWarna, rangkap: 2, laminating: false });
  assert.equal(o.harga.estimasi, h.hargaEstimasi);
  for (const v of Object.values(o.harga.rincian)) assert.equal(v, Math.round(v * 100) / 100);
  assert.equal(o.ringkasanHalaman.bw, halamanBw);
});

test("kertas Legal ditandai tarif simulasi", async () => {
  const o = await pesanLengkap(pesananValid({ jenisKertas: "Legal" }));
  assert.equal(o.harga.tarifSimulasi, true);
});

test("konfirmasi sebelum semua berkas terunggah ditolak dengan daftar berkas yang kurang", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  const k1 = await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A });
  assert.equal(k1.status, 400);
  assert.match(k1.body.message, /belum terunggah: bab1\.pdf, lampiran\.PDF/);

  storage.unggah(r.body.upload[0].path);
  const k2 = await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A });
  assert.match(k2.body.message, /belum terunggah: lampiran\.PDF\./);
  assert.equal((await api("GET", `/orders/${r.body.code}`, { klien: KLIEN_A })).body.statusAnalisis, "menunggu_upload");
});

test("konfirmasi: berkas di Storage yang bukan PDF atau terlalu besar ditolak", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  storage.unggah(r.body.upload[0].path, 1000, "image/png");
  storage.unggah(r.body.upload[1].path, 11 * 1024 * 1024);
  const k = await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A });
  assert.equal(k.status, 400);
  assert.match(k.body.message, /bab1\.pdf \(tipe image\/png\)/);
  assert.match(k.body.message, /lampiran\.PDF \(ukuran 11534336 byte\)/);
});

test("konfirmasi oleh pelanggan lain = 404", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  for (const u of r.body.upload) storage.unggah(u.path);
  assert.equal((await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_B })).status, 404);
  assert.equal((await api("POST", `/orders/${r.body.code}/upload-url`, { klien: KLIEN_B })).status, 404);
});

test("konfirmasi dua kali (berurutan atau bersamaan) hanya menganalisis sekali", async () => {
  repo = buatRepoMemori({ jedaMs: 5 }); setRepo(repo); // latensi seperti database sungguhan
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  for (const u of r.body.upload) storage.unggah(u.path);
  const [k1, k2] = await Promise.all([
    api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A }),
    api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A }),
  ]);
  assert.ok([200, 202].includes(k1.status) && [200, 202].includes(k2.status));
  await getAntrian().tunggu();
  const k3 = await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A });
  assert.equal(k3.body.statusAnalisis, "siap");
  assert.equal(repo._data.pages.length, 15, "halaman tidak tersimpan ganda");
});

test("POST /orders/:code/upload-url: URL baru sebelum konfirmasi, 409 sesudahnya", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  const u = await api("POST", `/orders/${r.body.code}/upload-url`, { klien: KLIEN_A });
  assert.equal(u.status, 200);
  assert.equal(u.body.upload.length, 2);
  for (const x of u.body.upload) storage.unggah(x.path);
  await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A });
  const lagi = await api("POST", `/orders/${r.body.code}/upload-url`, { klien: KLIEN_A });
  assert.equal(lagi.status, 409);
});

test("gagal membuat signed URL: pesanan tidak tertinggal setengah jadi", async () => {
  storage = buatStorageMemori({ gagalBuatUrl: true }); setStorage(storage);
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  assert.equal(r.status, 500);
  assert.equal(r.body.message, "Terjadi kesalahan di server.");
  assert.equal(repo._data.orders.length, 0);
  assert.equal(repo._data.files.length, 0);
});

test("gagal menyimpan berkas: pesanan tidak tertinggal setengah jadi", async () => {
  repo = buatRepoMemori({ gagalInsertFiles: true }); setRepo(repo);
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  assert.equal(r.status, 500);
  assert.equal(repo._data.orders.length, 0);
});

test("analisis gagal: pesanan tetap tersimpan dengan status gagal dan tanpa harga", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  for (const u of r.body.upload) storage.unggah(u.path);
  const o = await konfirmasiSinkron(r.body.code, () => { throw new Error("layanan AI mati"); });
  assert.equal(o.statusAnalisis, "gagal");
  assert.match(o.pesanAnalisis, /gagal/);
  assert.equal(o.harga, null);
});

// ---------------- validasi input ----------------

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
  assert.equal(repo._data.orders.length, 0);
});

test("X-Client-Id tidak ada atau bukan UUID: pesan membedakan keduanya", async () => {
  const tanpa = await api("POST", "/orders", { body: pesananValid() });
  assert.equal(tanpa.status, 400);
  assert.match(tanpa.body.message, /tidak ditemukan/);
  for (const klien of ["abc", '"0b6d1c3e-8f6a-4c1e-9b0a-1f2e3d4c5b6a"', "12345678-1234-1234-1234-123456789012"]) {
    const r = await api("POST", "/orders", { body: pesananValid(), klien });
    assert.equal(r.status, 400);
    assert.match(r.body.message, /harus berisi UUID.*Diterima/);
  }
});

test("kode bentrok dicoba ulang otomatis", async () => {
  repo = buatRepoMemori({ bentrokKode: 3 }); setRepo(repo);
  assert.equal((await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A })).status, 201);
});

// ---------------- akses pelanggan & admin ----------------

test("GET /orders/mine dan GET /orders/:code: pelanggan hanya melihat pesanannya sendiri", async () => {
  const a1 = (await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A })).body;
  const a2 = (await api("POST", "/orders", { body: pesananValid({ nama: "Kedua" }), klien: KLIEN_A })).body;
  const b1 = (await api("POST", "/orders", { body: pesananValid({ nama: "Orang Lain" }), klien: KLIEN_B })).body;

  const mine = await api("GET", "/orders/mine", { klien: KLIEN_A });
  assert.deepEqual(mine.body.map((o) => o.code), [a2.code, a1.code]);
  assert.equal(mine.body[0].berkas[0].halaman, undefined);
  assert.equal(mine.body[0].upload, undefined, "signed URL tidak ikut di daftar");

  assert.equal((await api("GET", `/orders/${a1.code}`, { klien: KLIEN_A })).status, 200);
  assert.equal((await api("GET", `/orders/${b1.code}`, { klien: KLIEN_A })).status, 404);
  assert.equal((await api("GET", "/orders/GM-000000-ZZZZ", { klien: KLIEN_A })).status, 404);
  assert.equal((await api("GET", "/orders/bukan-kode", { klien: KLIEN_A })).status, 404);
  assert.equal((await api("GET", `/orders/${a1.code}`)).status, 400);
});

test("admin: daftar, filter, paginasi, dan detail pesanan siapa pun", async () => {
  await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  const b = await pesanLengkap(pesananValid(), KLIEN_B);

  assert.equal((await api("GET", "/orders")).status, 401);
  assert.equal((await api("GET", "/orders", { admin: "kunci-salah-kunci-salah" })).status, 401);
  const semua = await api("GET", "/orders", { admin: KUNCI });
  assert.equal(semua.body.total, 2);
  assert.equal(semua.body.data[0].catatanAdmin, null);
  const d = await api("GET", `/orders/${b.code}`, { admin: KUNCI });
  assert.equal(d.status, 200);
  assert.ok(Array.isArray(d.body.berkas[0].halaman));
  assert.equal((await api("GET", "/orders?status=batal", { admin: KUNCI })).status, 400);
  assert.equal((await api("GET", "/orders?limit=500", { admin: KUNCI })).status, 400);
  const hal2 = await api("GET", "/orders?limit=1&offset=1", { admin: KUNCI });
  assert.equal(hal2.body.data.length, 1);
  assert.equal(hal2.body.total, 2);
});

test("GET /orders/:code/berkas/:idx: admin mendapat signed URL unduhan", async () => {
  const r = await api("POST", "/orders", { body: pesananValid(), klien: KLIEN_A });
  const belum = await api("GET", `/orders/${r.body.code}/berkas/0`, { admin: KUNCI });
  assert.equal(belum.status, 409);
  assert.match(belum.body.message, /belum diunggah/);

  for (const u of r.body.upload) storage.unggah(u.path);
  await api("POST", `/orders/${r.body.code}/upload-selesai`, { klien: KLIEN_A });
  const ok = await api("GET", `/orders/${r.body.code}/berkas/1`, { admin: KUNCI });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.nama, "lampiran.PDF");
  assert.equal(ok.body.berlakuDetik, 300);
  assert.match(ok.body.url, /^https:\/\/.*1\.pdf/);

  assert.equal((await api("GET", `/orders/${r.body.code}/berkas/0`, { klien: KLIEN_A })).status, 401, "pelanggan tidak bisa");
  assert.equal((await api("GET", `/orders/${r.body.code}/berkas/9`, { admin: KUNCI })).status, 404);
  assert.equal((await api("GET", `/orders/${r.body.code}/berkas/x`, { admin: KUNCI })).status, 404);
});

test("PATCH /orders/:code: admin mengubah status, catatan, dan harga final", async () => {
  const o = await pesanLengkap();
  assert.equal((await api("PATCH", `/orders/${o.code}`, { body: { status: "selesai" } })).status, 401);
  const s = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body: { status: "selesai", catatanAdmin: "Sudah diambil", hargaFinal: 12000 } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.status, "selesai");
  assert.ok(s.body.selesaiAt);
  assert.equal(s.body.catatanAdmin, "Sudah diambil");
  assert.equal(s.body.harga.final, 12000);
  assert.equal((await api("GET", "/orders?status=selesai", { admin: KUNCI })).body.total, 1);
  const balik = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body: { status: "belum_selesai" } });
  assert.equal(balik.body.selesaiAt, null);
  for (const [body, pola] of [[{}, /Tidak ada perubahan/], [{ status: "batal" }, /Status harus/], [{ hargaEstimasi: 1 }, /tidak bisa diubah/], [{ hargaFinal: -5 }, /Harga final/], [{ catatanAdmin: "x".repeat(501) }, /Catatan admin/]]) {
    const r = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body });
    assert.equal(r.status, 400);
    assert.match(r.body.message, pola);
  }
  assert.equal((await api("PATCH", "/orders/GM-000000-ZZZZ", { admin: KUNCI, body: { status: "selesai" } })).status, 404);
});

test("PATCH /orders/:code: tahap \"belum_selesai\" (tombol Batal selesai di frontend) membuka pesanan lagi", async () => {
  const o = await pesanLengkap();
  await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body: { status: "selesai" } });
  const r = await api("PATCH", `/orders/${o.code}`, { admin: KUNCI, body: { tahap: "belum_selesai" } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "belum_selesai");
  assert.equal(r.body.selesaiAt, null);
});

test("login admin belum dikonfigurasi: endpoint admin membalas 503 dengan petunjuk", async () => {
  const simpan = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "pendek";
  try {
    const r = await api("GET", "/orders", { admin: KUNCI });
    assert.equal(r.status, 503);
    assert.match(r.body.message, /JWT_SECRET/);
  } finally {
    process.env.JWT_SECRET = simpan;
  }
});

// ---------------- kelas tarif ditentukan model AI ----------------
// (dipulihkan dari commit 33c7399; sempat terhapus tidak sengaja saat penggabungan backend)

// 14 halaman dari keluaran model tim AI (Project Brief Template.pdf, 15 Des 2026)
const KELUARAN_MODEL = [[3.33, 10], [5.79, 10], [5.86, 10], [6.80, 10], [9.90, 30], [7.25, 10], [9.10, 10],
  [9.62, 30], [7.66, 10], [7.52, 10], [10.01, 30], [9.69, 30], [5.25, 10], [4.88, 10]]
  .map(([persenWarna, kelasWarna], i) => ({ noHalaman: i + 1, persenWarna, kelasWarna }));

async function konfirmasiDengan(halaman, body = pesananValid({ rangkap: 3, berkas: [{ nama: "brief.pdf", ukuran: 5000, jumlahHalaman: 14 }] })) {
  const r = await api("POST", "/orders", { body, klien: KLIEN_A });
  for (const u of r.body.upload) storage.unggah(u.path);
  return konfirmasiSinkron(r.body.code, () => ({ jumlahHalaman: halaman.length, halaman }));
}

test("harga dihitung dari kelas yang dikirim model, apa adanya", async () => {
  const o = await konfirmasiDengan(KELUARAN_MODEL);
  assert.equal(o.statusAnalisis, "siap");
  // model: 10 hal kelas 10 + 4 hal kelas 30 -> (5000 + 2400) x 3 = 22.200 -> Rp23.000
  // (bila kelas dihitung dari konfigurasi: 13 + 1 -> 21.300 -> Rp22.000; backend TIDAK melakukan ini)
  assert.equal(o.harga.estimasi, 23000);
  assert.deepEqual(o.ringkasanHalaman, { bw: 0, warna: { 10: 10, 30: 4 } });
  assert.deepEqual(o.berkas[0].halaman[4], { no: 5, persenWarna: 9.9, kelasWarna: 30 }, "persen dan kelas dari model tersimpan");
});

test("keluaran model yang tidak valid membuat analisis gagal, bukan harga yang salah", async () => {
  const salah = [
    [{ noHalaman: 1, persenWarna: 25, kelasWarna: 20 }],          // kelas tidak dikenal
    [{ noHalaman: 1, persenWarna: 120, kelasWarna: 100 }],        // persen di luar 0-100
    [{ noHalaman: 1, persenWarna: 25 }],                          // kelas tidak dikirim
    [{ noHalaman: 0, persenWarna: 5, kelasWarna: 10 }],           // nomor halaman salah
    [{ noHalaman: 1, persenWarna: 5, kelasWarna: 10, confidence: 1.7 }], // confidence di luar 0-1
  ];
  for (const hasil of salah) {
    const o = await konfirmasiDengan(hasil);
    assert.equal(o.statusAnalisis, "gagal", JSON.stringify(hasil));
    assert.equal(o.harga, null);
  }
});

test("format kontrak API (no, persenWarna, kelasWarna) juga diterima", async () => {
  const o = await konfirmasiDengan([{ no: 1, persenWarna: 0, kelasWarna: 0 }, { no: 2, persenWarna: 52.5, kelasWarna: 70 }],
    pesananValid({ rangkap: 1, berkas: [{ nama: "a.pdf", ukuran: 100, jumlahHalaman: 2 }] }));
  assert.equal(o.statusAnalisis, "siap");
  assert.equal(o.harga.estimasi, 2000); // 333,33 + 700 = 1.033,33 -> Rp2.000
});
