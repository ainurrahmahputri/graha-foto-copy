import { BATAS } from "../config/batas.js";
import { ValidasiError } from "./errors.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const STATUS_PESANAN = ["belum_selesai", "selesai"];

/** Memvalidasi dan merapikan body POST /api/orders. */
export function validasiPesananBaru(body, tarif) {
  if (!isObj(body)) throw new ValidasiError("Data pesanan harus berupa objek JSON.");

  const nama = typeof body.nama === "string" ? body.nama.trim().replace(/\s+/g, " ") : "";
  if (!nama || nama.length > BATAS.maksNama) throw new ValidasiError(`Nama wajib diisi (maksimal ${BATAS.maksNama} karakter).`);

  const noWa = typeof body.noWa === "string" ? body.noWa.replace(/[\s-]/g, "") : "";
  if (!/^\+?[0-9]{8,15}$/.test(noWa)) throw new ValidasiError("Nomor WhatsApp tidak valid. Contoh: 081234567890.");

  if (typeof body.jenisKertas !== "string" || !tarif.tarif[body.jenisKertas]) {
    throw new ValidasiError(`Jenis kertas tidak tersedia. Pilihan: ${Object.keys(tarif.tarif).join(", ")}.`);
  }

  const rangkap = body.rangkap ?? 1;
  if (!Number.isInteger(rangkap) || rangkap < 1 || rangkap > BATAS.maksRangkap) {
    throw new ValidasiError(`Jumlah rangkap harus bilangan bulat 1-${BATAS.maksRangkap}.`);
  }

  const laminating = body.laminating ?? false;
  if (typeof laminating !== "boolean") throw new ValidasiError("Pilihan laminating harus true atau false.");

  const { jilid, sisi, modeWarna } = body;
  if (modeWarna !== undefined && !["auto", "bw"].includes(modeWarna)) throw new ValidasiError("Pilihan mode warna tidak valid.");
  if (jilid !== undefined && !["none", "staples", "spiral"].includes(jilid)) throw new ValidasiError("Pilihan jilid tidak valid.");
  if (sisi !== undefined && !["1", "2"].includes(sisi)) throw new ValidasiError("Pilihan sisi cetak tidak valid.");

  let catatan = body.catatan ?? null;
  if (catatan !== null) {
    if (typeof catatan !== "string") throw new ValidasiError("Catatan harus berupa teks.");
    catatan = catatan.trim() || null;
    if (catatan && catatan.length > BATAS.maksCatatan) throw new ValidasiError(`Catatan maksimal ${BATAS.maksCatatan} karakter.`);
  }

  const berkas = body.berkas;
  if (!Array.isArray(berkas) || berkas.length < 1 || berkas.length > BATAS.maksBerkas) {
    throw new ValidasiError(`Pesanan harus berisi 1-${BATAS.maksBerkas} berkas PDF.`);
  }
  const berkasBersih = berkas.map((b, i) => {
    const ke = i + 1;
    if (!isObj(b)) throw new ValidasiError(`Data berkas ke-${ke} tidak valid.`);
    const n = typeof b.nama === "string" ? b.nama.trim() : "";
    if (!n || n.length > 255 || !/\.pdf$/i.test(n)) throw new ValidasiError(`Berkas ke-${ke} harus berupa file PDF.`);
    if (!Number.isInteger(b.ukuran) || b.ukuran < 1) throw new ValidasiError(`Ukuran berkas "${n}" tidak valid.`);
    if (b.ukuran > BATAS.maksUkuranBerkas) {
      throw new ValidasiError(`Berkas "${n}" melebihi batas ${BATAS.maksUkuranBerkas / 1024 / 1024} MB.`, 413);
    }
    if (!Number.isInteger(b.jumlahHalaman) || b.jumlahHalaman < 1 || b.jumlahHalaman > BATAS.maksHalamanPerBerkas) {
      throw new ValidasiError(`Jumlah halaman berkas "${n}" harus 1-${BATAS.maksHalamanPerBerkas}.`);
    }
    return { idx: i, nama: n, ukuran: b.ukuran, jumlahHalaman: b.jumlahHalaman };
  });

  return { nama, noWa, jenisKertas: body.jenisKertas, rangkap, laminating, catatan, jilid, sisi, modeWarna, berkas: berkasBersih };
}

/** Memvalidasi body PATCH /api/orders/:code (admin). */
export function validasiUbahPesanan(body) {
  if (!isObj(body)) throw new ValidasiError("Data perubahan harus berupa objek JSON.");
  const boleh = ["status", "tahap", "catatanAdmin", "hargaFinal"];
  const kunci = Object.keys(body);
  const asing = kunci.find((k) => !boleh.includes(k));
  if (asing) throw new ValidasiError(`Kolom "${asing}" tidak bisa diubah. Yang bisa diubah: ${boleh.join(", ")}.`);
  if (kunci.length === 0) throw new ValidasiError("Tidak ada perubahan yang dikirim.");

  const hasil = {};
  if ("status" in body) {
    if (!STATUS_PESANAN.includes(body.status)) throw new ValidasiError(`Status harus salah satu dari: ${STATUS_PESANAN.join(", ")}.`);
    hasil.status = body.status;
  }
  if (body.tahap === "belum_selesai") {
    // Frontend (live.js) mengirim "Batal selesai" lewat kolom tahap; artinya pesanan dibuka lagi.
    if (hasil.status === undefined) hasil.status = "belum_selesai";
  } else if ("tahap" in body) {
    if (body.tahap !== null && !["dikonfirmasi", "dicetak", "siap", "ditolak"].includes(body.tahap)) throw new ValidasiError("Tahap pesanan tidak valid.");
    hasil.tahap = body.tahap;
  }
  if ("catatanAdmin" in body) {
    const c = body.catatanAdmin;
    if (c !== null && typeof c !== "string") throw new ValidasiError("Catatan admin harus berupa teks.");
    const t = c === null ? null : c.trim() || null;
    if (t && t.length > BATAS.maksCatatan) throw new ValidasiError(`Catatan admin maksimal ${BATAS.maksCatatan} karakter.`);
    hasil.catatanAdmin = t;
  }
  if ("hargaFinal" in body) {
    const h = body.hargaFinal;
    if (h !== null && (!Number.isInteger(h) || h < 0 || h > BATAS.maksHargaFinal)) {
      throw new ValidasiError("Harga final harus bilangan bulat rupiah >= 0, atau null.");
    }
    hasil.hargaFinal = h;
  }
  return hasil;
}

/** Memvalidasi query GET /api/orders (admin). */
export function validasiFilterDaftar(q = {}) {
  const status = q.status || null;
  if (status && !STATUS_PESANAN.includes(status)) throw new ValidasiError(`Filter status harus salah satu dari: ${STATUS_PESANAN.join(", ")}.`);
  const angka = (v, def, min, max, nama) => {
    if (v === undefined || v === "") return def;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new ValidasiError(`Parameter ${nama} harus bilangan bulat ${min}-${max}.`);
    return n;
  };
  return {
    status,
    limit: angka(q.limit, BATAS.daftarDefault, 1, BATAS.daftarMaks, "limit"),
    offset: angka(q.offset, 0, 0, 1_000_000, "offset"),
  };
}
