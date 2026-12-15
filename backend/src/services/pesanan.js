/*
  Logika bisnis pesanan. Tidak bergantung langsung pada Supabase: semua akses data
  lewat "repo" (lihat src/repositories), sehingga bisa diuji dengan repo tiruan.
*/
import { tarif as tarifBawaan } from "../config/tarif.js";
import { BATAS } from "../config/batas.js";
import { hitungHarga, kelasDariPersen, ringkasHalaman } from "./harga.js";
import { analisisTiruan } from "./analisis.js";
import { buatKode, POLA_KODE } from "../utils/kode.js";
import { TidakDitemukanError } from "../utils/errors.js";
import { validasiPesananBaru, validasiUbahPesanan, validasiFilterDaftar } from "../utils/validasi.js";

const PERCOBAAN_KODE = 5;
const bulat2 = (x) => Math.round(x * 100) / 100;

/** Mengubah baris database menjadi JSON untuk API (camelCase). */
export function keJson(o, { admin = false, detail = false } = {}) {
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
    totalHalaman: berkas.reduce((a, f) => a + (f.jumlah_halaman ?? 0), 0),
    harga: o.harga_estimasi == null ? null : {
      estimasi: o.harga_estimasi,
      mentah: Number(o.harga_mentah),
      rincian: o.rincian_harga,
      versiTarif: o.versi_tarif,
      tarifSimulasi: o.tarif_simulasi,
      final: o.harga_final ?? null,
    },
    berkas: berkas.map((f) => {
      const b = { idx: f.idx, nama: f.nama_asli, ukuran: f.ukuran_bytes, jumlahHalaman: f.jumlah_halaman, uploadSelesai: f.upload_selesai };
      if (detail) {
        b.halaman = [...(f.order_pages ?? [])]
          .sort((x, y) => x.no_halaman - y.no_halaman)
          .map((p) => ({ no: p.no_halaman, persenWarna: Number(p.persen_warna), kelasWarna: p.kelas_warna }));
      }
      return b;
    }),
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    selesaiAt: o.selesai_at ?? null,
  };
  if (detail) {
    const ringkas = { bw: 0, warna: {} };
    for (const b of json.berkas) for (const h of b.halaman) {
      if (h.kelasWarna === 0) ringkas.bw++;
      else ringkas.warna[h.kelasWarna] = (ringkas.warna[h.kelasWarna] ?? 0) + 1;
    }
    json.ringkasanHalaman = ringkas;
  }
  if (admin) json.catatanAdmin = o.catatan_admin ?? null;
  return json;
}

/**
 * Menganalisis semua berkas pesanan, menyimpan hasil per halaman, lalu menghitung harga.
 * Bila analisis gagal, pesanan tetap tersimpan dengan status_analisis "gagal".
 */
export async function jalankanAnalisis(repo, order, files, { tarif = tarifBawaan, analisis = analisisTiruan } = {}) {
  await repo.updateOrder(order.id, { status_analisis: "dihitung", pesan_analisis: null });
  try {
    const halaman = [];
    const persen = [];
    for (const f of files) {
      const hasil = await analisis({ storagePath: f.storage_path, jumlahHalaman: f.jumlah_halaman });
      for (const h of hasil) {
        halaman.push({ file_id: f.id, no_halaman: h.noHalaman, persen_warna: h.persenWarna, kelas_warna: kelasDariPersen(h.persenWarna) });
        persen.push(h.persenWarna);
      }
    }
    await repo.insertPages(halaman);
    const { halamanBw, halamanWarna } = ringkasHalaman(persen);
    const h = hitungHarga({ jenisKertas: order.jenis_kertas, halamanBw, halamanWarna, rangkap: order.rangkap, laminating: order.laminating }, tarif);
    return await repo.updateOrder(order.id, {
      status_analisis: "siap",
      harga_estimasi: h.hargaEstimasi,
      harga_mentah: bulat2(h.hargaMentah),
      rincian_harga: Object.fromEntries(Object.entries(h.rincian).map(([k, v]) => [k, bulat2(v)])),
      versi_tarif: h.versiTarif,
      tarif_simulasi: h.tarifSimulasi,
    });
  } catch (err) {
    console.error(`Analisis pesanan ${order.code} gagal:`, err);
    return await repo.updateOrder(order.id, {
      status_analisis: "gagal",
      pesan_analisis: "Analisis berkas gagal. Silakan hubungi admin atau unggah ulang berkasnya.",
    });
  }
}

/** POST /api/orders */
export async function buatPesanan(repo, clientId, body, { tarif = tarifBawaan, analisis = analisisTiruan, sekarang = () => new Date() } = {}) {
  const data = validasiPesananBaru(body, tarif);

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
        tarif_simulasi: (tarif.tarif_simulasi ?? []).includes(data.jenisKertas),
      });
      break;
    } catch (err) {
      if (err.code === "23505" && coba < PERCOBAAN_KODE) continue; // kode kebetulan sudah dipakai
      throw err;
    }
  }

  let files;
  try {
    files = await repo.insertFiles(data.berkas.map((b) => ({
      order_id: order.id,
      idx: b.idx,
      nama_asli: b.nama,
      storage_path: `orders/${order.code}/${b.idx}.pdf`, // nama di bucket ditentukan server
      ukuran_bytes: b.ukuran,
      jumlah_halaman: b.jumlahHalaman,
    })));
  } catch (err) {
    await repo.deleteOrder(order.id).catch(() => {}); // jangan tinggalkan pesanan tanpa berkas
    throw err;
  }

  // Tahap 5: analisis tiruan langsung dijalankan.
  // Tahap 6-7: dipicu setelah upload ke Storage selesai, berjalan di latar belakang + polling.
  await jalankanAnalisis(repo, order, files, { tarif, analisis });
  return detailPesanan(repo, order.code, { clientId });
}

/** GET /api/orders/:code. Pelanggan hanya bisa melihat pesanannya sendiri. */
export async function detailPesanan(repo, code, { clientId = null, admin = false } = {}) {
  if (!POLA_KODE.test(code)) throw new TidakDitemukanError();
  const o = await repo.getByCode(code);
  // Pesanan milik orang lain dijawab 404 (bukan 403) supaya kode pesanan tidak bisa ditebak-tebak.
  if (!o || (!admin && o.client_id !== clientId)) throw new TidakDitemukanError();
  return keJson(o, { admin, detail: true });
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
  if (ubah.catatanAdmin !== undefined) patch.catatan_admin = ubah.catatanAdmin;
  if (ubah.hargaFinal !== undefined) patch.harga_final = ubah.hargaFinal;

  if (Object.keys(patch).length) await repo.updateOrder(o.id, patch);
  return detailPesanan(repo, code, { admin: true });
}
