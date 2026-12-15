import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validasiTarif, validasiKelas, muatKonfigurasi } from "../src/config/tarif.js";

const asli = () => JSON.parse(readFileSync(new URL("../src/config/tarif.json", import.meta.url), "utf8"));
const kelasAsli = () => JSON.parse(readFileSync(new URL("../src/config/konfigurasi_kelas.json", import.meta.url), "utf8"));

test("konfigurasi bawaan valid dan bisa dimuat", () => {
  const { tarif, kelas } = muatKonfigurasi();
  assert.deepEqual(tarif.kelas_warna, [10, 30, 70, 100]);
  assert.ok(tarif.tarif.A4);
  assert.equal(kelas.kelas[0], 0);
  assert.ok(Object.isFrozen(tarif.tarif.A4.warna), "konfigurasi harus read-only");
});

test("tarif: harga warna yang hilang terdeteksi", () => {
  const t = asli(); delete t.tarif.A4.warna["30"];
  assert.match(validasiTarif(t).join(), /tarif\.A4\.warna\."30"/);
});

test("tarif: bw_per_lembar 0 ditolak", () => {
  const t = asli(); t.tarif.Legal.bw_per_lembar = 0;
  assert.match(validasiTarif(t).join(), /Legal\.bw_per_lembar/);
});

test("tarif: tarif_simulasi menyebut kertas yang tidak ada", () => {
  const t = asli(); t.tarif_simulasi = ["F4"];
  assert.match(validasiTarif(t).join(), /"F4"/);
});

test("tarif: kelas_warna tidak urut atau tidak berakhir di 100", () => {
  const t = asli(); t.kelas_warna = [30, 10, 70];
  const m = validasiTarif(t).join();
  assert.match(m, /urut naik/);
  assert.match(m, /terakhir harus 100/);
});

test("tarif: pembulatan dan laminating tidak valid", () => {
  const t = asli(); t.pembulatan.kelipatan = 0; t.pembulatan.arah = "ke bawah"; t.laminating_per_lembar = -1;
  const m = validasiTarif(t).join();
  assert.match(m, /kelipatan/); assert.match(m, /arah/); assert.match(m, /laminating/);
});

test("kelas: batas yang bercelah terdeteksi", () => {
  const k = kelasAsli(); k.batas_bawah["70"] = 50; // seharusnya 45
  assert.match(validasiKelas(k, [10, 30, 70, 100]).join(), /kelas 70 harus mulai dari 45/);
});

test("kelas: tidak sama dengan kelas_warna di tarif", () => {
  assert.match(validasiKelas(kelasAsli(), [10, 30, 100]).join(), /tidak sama dengan kelas_warna/);
});
