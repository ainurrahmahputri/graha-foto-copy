import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hitungHarga, kelasDariPersen, ringkasHalaman, HargaError } from "../src/services/harga.js";
import { kelas } from "../src/config/tarif.js";

// Pembaca CSV sederhana (file uji tidak memakai koma di dalam nilai).
function bacaCsv(nama) {
  const [kepala, ...baris] = readFileSync(new URL(`./fixtures/${nama}`, import.meta.url), "utf8").trim().split(/\r?\n/);
  const kolom = kepala.split(",");
  return baris.map((b) => Object.fromEntries(b.split(",").map((v, i) => [kolom[i], v])));
}

const dariBaris = (r) => ({
  jenisKertas: r.jenis_kertas,
  halamanBw: Number(r.hal_bw),
  halamanWarna: { 10: Number(r.hal_10), 30: Number(r.hal_30), 70: Number(r.hal_70), 100: Number(r.hal_100) },
  rangkap: Number(r.rangkap),
  laminating: r.laminating === "ya",
});

test("35 kasus uji harga dari tim Data Science", () => {
  const kasus = bacaCsv("kasus_uji_harga.csv");
  assert.equal(kasus.length, 35);
  for (const [i, r] of kasus.entries()) {
    assert.equal(hitungHarga(dariBaris(r)).hargaEstimasi, Number(r.harga_estimasi), `kasus baris ${i + 2}: ${JSON.stringify(r)}`);
  }
});

test("1.131 pesanan sintetis: harga mentah dan estimasi cocok", () => {
  const data = bacaCsv("pesanan_sintetis.csv");
  assert.equal(data.length, 1131);
  for (const r of data) {
    const h = hitungHarga(dariBaris(r));
    assert.equal(h.hargaEstimasi, Number(r.harga_estimasi), r.order_id);
    assert.ok(Math.abs(h.hargaMentah - Number(r.harga_mentah)) < 0.01, `${r.order_id} harga mentah`);
    assert.equal(h.totalLembar, Number(r.total_lembar), `${r.order_id} total lembar`);
    assert.equal(h.tarifSimulasi, r.tarif_simulasi === "ya", `${r.order_id} tanda simulasi`);
  }
});

test("tabel semua kombinasi: harga bayar 1 lembar", () => {
  for (const r of bacaCsv("tabel_harga_semua_kombinasi.csv")) {
    const kelasWarna = r.mode.match(/Warna (\d+)%/)?.[1];
    const h = hitungHarga({
      jenisKertas: r.jenis_kertas,
      halamanBw: kelasWarna ? 0 : 1,
      halamanWarna: kelasWarna ? { [kelasWarna]: 1 } : {},
      laminating: r.laminating === "ya",
    });
    assert.equal(h.hargaEstimasi, Number(r.harga_bayar_1_lembar), `${r.jenis_kertas} ${r.mode} lam=${r.laminating}`);
  }
});

test("pembulatan: 3 halaman B/W tepat Rp1.000, bukan Rp2.000", () => {
  assert.equal(hitungHarga({ jenisKertas: "A4", halamanBw: 3 }).hargaEstimasi, 1000);
  assert.equal(hitungHarga({ jenisKertas: "A4", halamanBw: 9 }).hargaEstimasi, 3000);
  assert.equal(hitungHarga({ jenisKertas: "A4", halamanBw: 10 }).hargaEstimasi, 4000);
});

test("rincian dan tanda tarif simulasi", () => {
  const h = hitungHarga({ jenisKertas: "Legal", halamanBw: 3, halamanWarna: { 70: 1 }, rangkap: 2, laminating: true });
  assert.deepEqual(h.rincian, { cetakBw: 2000, cetakWarna: 1400, laminating: 40000 });
  assert.equal(h.totalLembar, 8);
  assert.equal(h.hargaEstimasi, 44000);
  assert.equal(h.tarifSimulasi, true);
});

test("input tidak valid ditolak dengan HargaError (status 400)", () => {
  const salah = [
    { jenisKertas: "F4", halamanBw: 1 },
    { jenisKertas: "A4", halamanBw: -1 },
    { jenisKertas: "A4", halamanBw: 1.5 },
    { jenisKertas: "A4", halamanWarna: { 50: 1 } },
    { jenisKertas: "A4", halamanBw: 1, rangkap: 0 },
    { jenisKertas: "A4", halamanBw: 1, laminating: "ya" },
    { jenisKertas: "A4" },
    undefined,
  ];
  for (const s of salah) {
    assert.throws(() => hitungHarga(s), (e) => e instanceof HargaError && e.status === 400, JSON.stringify(s));
  }
});

test("kelasDariPersen mengikuti konfigurasi_kelas.json", () => {
  assert.equal(kelasDariPersen(0), 0);
  assert.equal(kelasDariPersen(kelas.eps_nol - 0.01), 0);
  assert.equal(kelasDariPersen(kelas.eps_nol), 10);
  for (const c of [10, 30, 70, 100]) {
    const atas = kelas.batas_atas[String(c)];
    assert.equal(kelasDariPersen(atas), c, `tepat di batas atas ${atas}% masuk kelas ${c}`);
    if (c !== 100) assert.notEqual(kelasDariPersen(atas + 0.01), c, `${atas + 0.01}% sudah kelas berikutnya`);
  }
  assert.throws(() => kelasDariPersen(101), HargaError);
  assert.throws(() => kelasDariPersen(Number.NaN), HargaError);
});

test("ringkasHalaman menghitung halaman per kelas", () => {
  assert.deepEqual(ringkasHalaman([0, 0.1, 5, 9.9, 100]), { halamanBw: 2, halamanWarna: { 10: 2, 100: 1 } });
});
