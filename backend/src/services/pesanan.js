/*
  Logika bisnis pesanan. Tidak bergantung langsung pada Supabase: semua akses data
  lewat "repo" (lihat src/repositories), sehingga bisa diuji dengan repo tiruan.
*/
import { tarif as tarifBawaan } from "../config/tarif.js";
import { BATAS } from "../config/batas.js";
import { hitungHarga } from "./harga.js";
import { tarifToko } from "./hargaToko.js";
import { validasiAmbil } from "./jamAmbil.js";
import { analisisTiruan } from "./analisis.js";
import { AnalisisError, PESAN } from "./klienAi.js";
import { konfigurasiAnalisis } from "../config/analisis.js";
import { buatKode, POLA_KODE } from "../utils/kode.js";
import { TidakDitemukanError, ValidasiError } from "../utils/errors.js";
import { validasiPesananBaru, validasiUbahPesanan, validasiFilterDaftar } from "../utils/validasi.js";

const PERCOBAAN_KODE = 5;
const bulat2 = (x) => Math.round(x * 100) / 100;

/** rincian_harga menyimpan juga "perBerkas"; bentuk "rincian" untuk API tetap seperti sebelumnya. */
function rincianTanpaBerkas(r) {
  if (!r) return r;
  const { perBerkas, ...sisa } = r; // eslint-disable-line no-unused-vars
  return sisa;
}

/** Mengubah baris database menjadi JSON untuk API (camelCase). */
export function keJson(o, { admin = false, detail = false, ambangConfidence = 0.6 } = {}) {
  const berkas = [...(o.order_files ?? [])].sort((a, b) => a.idx - b.idx);
  const json = {
    code: o.code,
    status: o.status,
    statusAnalisis: o.status_analisis,
    pesanAnalisis: o.pesan_analisis ?? null,
    nama: o.nama_pelanggan,
    noWa: o.no_wa,
    jenisKertas: o.jenis_kertas,
    rangkap: o.rangkap,
    laminating: o.laminating,
    catatan: o.catatan ?? null,
    jilid: o.jilid ?? "none",
    sisi: o.sisi ?? "1",
    modeWarna: o.mode_warna ?? "auto",
    ambilAt: o.ambil_at ?? null,
    totalHalaman: berkas.reduce((a, f) => a + (f.jumlah_halaman ?? 0), 0),
    harga: o.harga_estimasi == null ? null : {
      estimasi: o.harga_estimasi,
      mentah: Number(o.harga_mentah),
      rincian: rincianTanpaBerkas(o.rincian_harga),
      perBerkas: o.rincian_harga?.perBerkas ?? null,
      versiTarif: o.versi_tarif,
      tarifSimulasi: o.tarif_simulasi,
      final: o.harga_final ?? null,
    },
    berkas: berkas.map((f) => {
      const b = { idx: f.idx, nama: f.nama_asli, ukuran: f.ukuran_bytes, jumlahHalaman: f.jumlah_halaman, uploadSelesai: f.upload_selesai };
      if (f.saran) b.saran = f.saran;
      if (detail) {
        b.halaman = [...(f.order_pages ?? [])]
          .sort((x, y) => x.no_halaman - y.no_halaman)
          .map((p) => {
            const h = { no: p.no_halaman, persenWarna: Number(p.persen_warna), kelasWarna: p.kelas_warna };
            if (admin) {
              h.confidence = p.confidence == null ? null : Number(p.confidence);
              h.perluDicek = h.confidence != null && h.confidence < ambangConfidence; // keyakinan model rendah
            }
            return h;
          });
      }
      return b;
    }),
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    selesaiAt: o.selesai_at ?? null,
    metodeBayar: o.metode_bayar ?? null,
    buktiAt: o.bukti_at ?? null,
    tahap: o.tahap ?? null,
    alasanTolak: o.tahap === "ditolak" ? (o.catatan_admin ?? null) : null,
  };
  if (detail) {
    const ringkas = { bw: 0, warna: {} };
    for (const b of json.berkas) for (const h of b.halaman) {
      if (h.kelasWarna === 0) ringkas.bw++;
      else ringkas.warna[h.kelasWarna] = (ringkas.warna[h.kelasWarna] ?? 0) + 1;
    }
    if (admin) ringkas.perluDicek = json.berkas.reduce((a, b) => a + b.halaman.filter((h) => h.perluDicek).length, 0);
    json.ringkasanHalaman = ringkas;
  }
  if (admin) json.catatanAdmin = o.catatan_admin ?? null;
  return json;
}

/**
 * Memeriksa satu hasil halaman dari model AI. Kelas tarif DITENTUKAN MODEL; backend hanya
 * memastikan nilainya valid, lalu memakainya apa adanya untuk menghitung harga.
 */
export function bacaHasilHalaman(x, tarif = tarifBawaan) {
  const kelasValid = [0, ...tarif.kelas_warna];
  const noHalaman = x?.noHalaman ?? x?.no;
  if (!Number.isInteger(noHalaman) || noHalaman < 1) throw new Error(`Hasil model: nomor halaman tidak valid (${noHalaman}).`);
  const persenWarna = x.persenWarna;
  if (typeof persenWarna !== "number" || !Number.isFinite(persenWarna) || persenWarna < 0 || persenWarna > 100) {
    throw new Error(`Hasil model: persenWarna halaman ${noHalaman} harus angka 0-100.`);
  }
  if (!kelasValid.includes(x.kelasWarna)) {
    throw new Error(`Hasil model: kelasWarna halaman ${noHalaman} harus salah satu dari ${kelasValid.join(", ")}.`);
  }
  let confidence = null;
  if (x.confidence != null) {
    if (typeof x.confidence !== "number" || !(x.confidence >= 0 && x.confidence <= 1)) {
      throw new Error(`Hasil model: confidence halaman ${noHalaman} harus angka 0-1.`);
    }
    confidence = Math.round(x.confidence * 10000) / 10000;
  }
  return { noHalaman, persenWarna: bulat2(persenWarna), kelasWarna: x.kelasWarna, confidence };
}

/**
 * Memeriksa hasil satu berkas: jumlah halaman wajar, setiap halaman 1..N ada tepat satu kali.
 * Hasil yang tidak lengkap ditolak (lebih baik gagal daripada harga yang salah).
 */
export function bacaHasilBerkas(hasil, tarif = tarifBawaan, maksHalaman = BATAS.maksHalamanPerBerkas) {
  const n = hasil?.jumlahHalaman;
  if (!Number.isInteger(n) || n < 1) throw new Error(`Hasil model: jumlah halaman tidak valid (${n}).`);
  if (n > maksHalaman) {
    throw new AnalisisError(`PDF ${n} halaman melebihi batas ${maksHalaman}`, { pesanPengguna: PESAN.terlaluBanyakHalaman(maksHalaman) });
  }
  if (!Array.isArray(hasil.halaman) || hasil.halaman.length !== n) {
    throw new Error(`Hasil model: rincian berisi ${hasil.halaman?.length} halaman, padahal jumlah halaman ${n}.`);
  }
  const halaman = hasil.halaman.map((x) => bacaHasilHalaman(x, tarif)).sort((a, b) => a.noHalaman - b.noHalaman);
  halaman.forEach((h, i) => {
    if (h.noHalaman !== i + 1) throw new Error(`Hasil model: halaman ${i + 1} tidak ada atau ganda.`);
  });
  return { jumlahHalaman: n, halaman };
}

/** Analisis tiruan untuk satu berkas (ANALISIS_MODE=tiruan). */
export async function analisisTiruanBerkas({ file }) {
  return { jumlahHalaman: file.jumlah_halaman, halaman: analisisTiruan({ storagePath: file.storage_path, jumlahHalaman: file.jumlah_halaman }) };
}

/**
 * Menganalisis semua berkas satu pesanan (dipanggil antrian di latar belakang), menyimpan hasil
 * per halaman, memperbarui jumlah halaman sebenarnya, lalu menghitung harga dari kelas tarif model.
 * Hanya memproses pesanan berstatus "dihitung"; aman dijalankan ulang (hasil lama diganti).
 * Bila gagal, pesanan tetap ada dengan status "gagal" dan pesan yang bisa ditampilkan.
 */
export async function prosesAnalisis(repo, storage, code, { tarif = null, analisis = analisisTiruanBerkas, log = console } = {}) {
  const o = await repo.getByCode(code);
  if (!o || o.status_analisis !== "dihitung") return null; // sudah selesai/diubah proses lain
  const files = [...(o.order_files ?? [])].sort((a, b) => a.idx - b.idx);
  const mulai = Date.now();
  try {
    tarif ??= await tarifToko(repo); // harga terbaru dari dashboard admin
    const halaman = [];
    const halamanWarna = {};
    let halamanBw = 0;
    const paksaBw = o.mode_warna === "bw"; // pelanggan memilih semua halaman dicetak hitam putih
    const perBerkas = [];
    for (const f of files) {
      let bwFile = 0;
      const warnaFile = {};
      const mentah = await analisis({ file: f, storage, code });
      const hasil = bacaHasilBerkas(mentah, tarif);
      if (mentah.saran) await repo.updateFile(f.id, { saran: mentah.saran });
      if (hasil.jumlahHalaman !== f.jumlah_halaman) {
        await repo.updateFile(f.id, { jumlah_halaman: hasil.jumlahHalaman }); // jumlah sebenarnya dari PDF
      }
      for (const h of hasil.halaman) {
        halaman.push({ file_id: f.id, no_halaman: h.noHalaman, persen_warna: h.persenWarna, kelas_warna: h.kelasWarna, confidence: h.confidence });
        if (h.kelasWarna === 0 || paksaBw) { halamanBw++; bwFile++; }
        else { halamanWarna[h.kelasWarna] = (halamanWarna[h.kelasWarna] ?? 0) + 1; warnaFile[h.kelasWarna] = (warnaFile[h.kelasWarna] ?? 0) + 1; }
      }
      const hf = hitungHarga({ jenisKertas: o.jenis_kertas, halamanBw: bwFile, halamanWarna: warnaFile, rangkap: o.rangkap, laminating: o.laminating }, tarif);
      perBerkas.push({ idx: f.idx, nama: f.nama_asli, halaman: hf.totalHalaman, bw: bwFile, warna: warnaFile, harga: bulat2(hf.hargaMentah) });
    }
    await repo.deletePagesForFiles(files.map((f) => f.id)); // bila dijalankan ulang
    await repo.insertPages(halaman);
    const h = hitungHarga({ jenisKertas: o.jenis_kertas, halamanBw, halamanWarna, rangkap: o.rangkap, laminating: o.laminating, jilid: o.jilid ?? "none" }, tarif);
    const hasil = await repo.updateOrder(o.id, {
      status_analisis: "siap",
      pesan_analisis: null,
      harga_estimasi: h.hargaEstimasi,
      harga_mentah: bulat2(h.hargaMentah),
      rincian_harga: { ...Object.fromEntries(Object.entries(h.rincian).map(([k, v]) => [k, bulat2(v)])), perBerkas },
      versi_tarif: h.versiTarif,
      tarif_simulasi: h.tarifSimulasi,
    });
    log.info?.(`[analisis] ${code} siap: ${halaman.length} halaman, Rp${h.hargaEstimasi}, ${Date.now() - mulai} ms`);
    return hasil;
  } catch (err) {
    log.error?.(`[analisis] ${code} gagal:`, err.message);
    return repo.updateOrder(o.id, {
      status_analisis: "gagal",
      pesan_analisis: err instanceof AnalisisError ? err.pesanPengguna
        : String(err.message).startsWith("Hasil model") ? PESAN.hasilTidakValid
        : PESAN.gagalUmum,
    });
  }
}

/** POST /api/orders: mencatat pesanan dan membalas signed upload URL untuk tiap berkas. */
export async function buatPesanan(repo, storage, clientId, body, { tarif = tarifBawaan, sekarang = () => new Date() } = {}) {
  const data = validasiPesananBaru(body, tarif);
  const ambil = await validasiAmbil(repo, body.ambilAt, sekarang());

  let order;
  for (let coba = 1; ; coba++) {
    try {
      order = await repo.insertOrder({
        code: buatKode(sekarang()),
        client_id: clientId,
        nama_pelanggan: data.nama,
        no_wa: data.noWa,
        jenis_kertas: data.jenisKertas,
        rangkap: data.rangkap,
        laminating: data.laminating,
        catatan: data.catatan,
        ...(data.jilid ? { jilid: data.jilid } : {}),
        ...(data.sisi ? { sisi: data.sisi } : {}),
        ...(data.modeWarna && data.modeWarna !== "auto" ? { mode_warna: data.modeWarna } : {}),
        ...(ambil ? { ambil_at: ambil } : {}),
        tarif_simulasi: (tarif.tarif_simulasi ?? []).includes(data.jenisKertas),
      });
      break;
    } catch (err) {
      if (err.code === "23505" && coba < PERCOBAAN_KODE) continue; // kode kebetulan sudah dipakai
      throw err;
    }
  }

  let upload;
  try {
    const files = await repo.insertFiles(data.berkas.map((b) => ({
      order_id: order.id,
      idx: b.idx,
      nama_asli: b.nama,
      storage_path: pathBerkas(order.code, b.idx), // nama di bucket ditentukan server
      ukuran_bytes: b.ukuran,
      jumlah_halaman: b.jumlahHalaman,
    })));
    upload = await urlUploadUntuk(storage, files);
  } catch (err) {
    await repo.deleteOrder(order.id).catch(() => {}); // jangan tinggalkan pesanan setengah jadi
    throw err;
  }

  return { ...(await detailPesanan(repo, order.code, { clientId })), upload, uploadBerlakuMenit: 120 };
}

export const pathBerkas = (code, idx) => `orders/${code}/${idx}.pdf`;

async function urlUploadUntuk(storage, files) {
  const urut = [...files].sort((a, b) => a.idx - b.idx);
  return Promise.all(urut.map(async (f) => ({ idx: f.idx, nama: f.nama_asli, ...(await storage.buatUrlUpload(f.storage_path)) })));
}

async function ambilMilik(repo, code, clientId) {
  if (!POLA_KODE.test(code)) throw new TidakDitemukanError();
  const o = await repo.getByCode(code);
  if (!o || o.client_id !== clientId) throw new TidakDitemukanError();
  return o;
}

/** POST /api/orders/:code/upload-url: URL baru untuk berkas yang belum terunggah (mis. URL lama kedaluwarsa). */
export async function buatUrlUploadUlang(repo, storage, code, clientId) {
  const o = await ambilMilik(repo, code, clientId);
  if (o.status_analisis !== "menunggu_upload") {
    throw new ValidasiError("Berkas pesanan ini sudah dikonfirmasi, tidak bisa diunggah ulang.", 409);
  }
  return { upload: await urlUploadUntuk(storage, o.order_files ?? []), uploadBerlakuMenit: 120 };
}

/**
 * POST /api/orders/:code/upload-selesai: memastikan semua berkas ada di Storage, lalu memulai analisis.
 * Aman dipanggil berulang: bila sudah dikonfirmasi, cukup mengembalikan data pesanan.
 */
export async function konfirmasiUpload(repo, storage, code, clientId, { jadwalkan } = {}) {
  const o = await ambilMilik(repo, code, clientId);
  if (o.status_analisis !== "menunggu_upload") return keJson(o, { detail: true });

  const objek = new Map((await storage.daftarObjek(`orders/${o.code}`)).map((x) => [`orders/${o.code}/${x.nama}`, x]));
  const files = [...(o.order_files ?? [])].sort((a, b) => a.idx - b.idx);
  const belum = [];
  const salah = [];
  for (const f of files) {
    const x = objek.get(f.storage_path);
    if (!x) belum.push(f.nama_asli);
    else if (x.ukuran < 1 || x.ukuran > BATAS.maksUkuranBerkas) salah.push(`${f.nama_asli} (ukuran ${x.ukuran} byte)`);
    else if (x.mimetype && x.mimetype !== "application/pdf") salah.push(`${f.nama_asli} (tipe ${x.mimetype})`);
  }
  if (belum.length) throw new ValidasiError(`Berkas belum terunggah: ${belum.join(", ")}. Unggah dulu, lalu konfirmasi lagi.`);
  if (salah.length) throw new ValidasiError(`Berkas tidak valid: ${salah.join(", ")}. Hanya PDF maksimal ${BATAS.maksUkuranBerkas / 1024 / 1024} MB.`);

  // Kunci: hanya satu permintaan yang boleh memindahkan status menunggu_upload -> dihitung.
  const dikunci = await repo.ubahStatusAnalisisJika(o.id, "menunggu_upload", "dihitung");
  if (!dikunci) return detailPesanan(repo, code, { clientId });

  for (const f of files) {
    await repo.updateFile(f.id, { upload_selesai: true, ukuran_bytes: objek.get(f.storage_path).ukuran });
  }
  // Analisis berjalan di latar belakang; frontend memantau GET /orders/:code/status (polling).
  await jadwalkan(code);
  return detailPesanan(repo, code, { clientId });
}

/** POST /api/orders/:code/analisis-ulang (admin): menjadwalkan ulang analisis pesanan yang gagal. */
export async function analisisUlang(repo, code, { jadwalkan } = {}) {
  if (!POLA_KODE.test(code)) throw new TidakDitemukanError();
  const o = await repo.getByCode(code);
  if (!o) throw new TidakDitemukanError();
  if (o.status_analisis !== "gagal") {
    throw new ValidasiError(`Analisis ulang hanya untuk pesanan yang gagal (status sekarang: ${o.status_analisis}).`, 409);
  }
  const dikunci = await repo.ubahStatusAnalisisJika(o.id, "gagal", "dihitung");
  if (dikunci) await jadwalkan(code);
  return detailPesanan(repo, code, { admin: true });
}

/** GET /api/orders/:code/status: ringkas untuk polling. */
export async function statusPesanan(repo, code, { clientId = null, admin = false } = {}) {
  const d = await detailPesanan(repo, code, { clientId, admin });
  return {
    code: d.code,
    statusAnalisis: d.statusAnalisis,
    pesanAnalisis: d.pesanAnalisis,
    status: d.status,
    totalHalaman: d.totalHalaman,
    hargaEstimasi: d.harga?.estimasi ?? null,
    selesai: d.statusAnalisis === "siap" || d.statusAnalisis === "gagal", // berhenti polling bila true
  };
}

/** GET /api/orders/:code/berkas/:idx (admin): signed URL unduhan, berlaku 5 menit. */
export async function urlUnduhBerkas(repo, storage, code, idxParam) {
  const idx = Number(idxParam);
  if (!POLA_KODE.test(code) || !Number.isInteger(idx) || idx < 0) throw new TidakDitemukanError("Berkas tidak ditemukan.");
  const o = await repo.getByCode(code);
  const f = o?.order_files?.find((x) => x.idx === idx);
  if (!f) throw new TidakDitemukanError("Berkas tidak ditemukan.");
  if (!f.upload_selesai) throw new ValidasiError("Berkas ini belum diunggah pelanggan.", 409);
  const detik = 300;
  return { idx, nama: f.nama_asli, url: await storage.buatUrlUnduh(f.storage_path, detik, f.nama_asli), berlakuDetik: detik };
}

/** GET /api/orders/:code. Pelanggan hanya bisa melihat pesanannya sendiri. */
export async function detailPesanan(repo, code, { clientId = null, admin = false } = {}) {
  if (!POLA_KODE.test(code)) throw new TidakDitemukanError();
  const o = await repo.getByCode(code);
  // Pesanan milik orang lain dijawab 404 (bukan 403) supaya kode pesanan tidak bisa ditebak-tebak.
  if (!o || (!admin && o.client_id !== clientId)) throw new TidakDitemukanError();
  return keJson(o, { admin, detail: true, ambangConfidence: konfigurasiAnalisis().ambangConfidence });
}

/** GET /api/orders/mine */
export async function daftarMilik(repo, clientId) {
  const rows = await repo.listByClient(clientId, BATAS.daftarDefault);
  return rows.map((o) => keJson(o));
}

/** GET /api/orders (admin) */
export async function daftarSemua(repo, query) {
  const f = validasiFilterDaftar(query);
  const { data, total } = await repo.list(f);
  return { data: data.map((o) => keJson(o, { admin: true })), total, limit: f.limit, offset: f.offset };
}

/** PATCH /api/orders/:code (admin) */
export async function ubahPesanan(repo, code, body, { sekarang = () => new Date() } = {}) {
  const ubah = validasiUbahPesanan(body);
  if (!POLA_KODE.test(code)) throw new TidakDitemukanError();
  const o = await repo.getByCode(code);
  if (!o) throw new TidakDitemukanError();

  const patch = {};
  if (ubah.status !== undefined && ubah.status !== o.status) {
    patch.status = ubah.status;
    patch.selesai_at = ubah.status === "selesai" ? sekarang().toISOString() : null;
  }
  if (ubah.tahap !== undefined && ubah.tahap !== (o.tahap ?? null)) patch.tahap = ubah.tahap;
  if (ubah.catatanAdmin !== undefined) patch.catatan_admin = ubah.catatanAdmin;
  if (ubah.hargaFinal !== undefined) patch.harga_final = ubah.hargaFinal;

  if (Object.keys(patch).length) await repo.updateOrder(o.id, patch);
  return detailPesanan(repo, code, { admin: true });
}
