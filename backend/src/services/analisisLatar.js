/*
  Analisis warna di latar belakang (Tahap 7): antrian, pemulihan setelah restart, dan penyapu berkala.

  Alur: konfirmasi upload -> status "dihitung" -> jadwalkan(code) -> antrian memanggil prosesAnalisis
        -> backend mengunduh PDF dari Storage -> POST ke layanan model -> simpan hasil per halaman
        -> hitung harga -> status "siap" (atau "gagal"). Frontend memantau dengan polling.
*/
import { konfigurasiAnalisis } from "../config/analisis.js";
import { getRepo, getStorage } from "../repositories/index.js";
import { buatAntrian } from "./antrianAnalisis.js";
import { prosesAnalisis, analisisTiruanBerkas } from "./pesanan.js";
import { prediksiBerkas } from "./klienAi.js";

/** Fungsi analisis satu berkas sesuai mode: model sungguhan (ai) atau tiruan. */
export function buatPenganalisis(cfg) {
  if (cfg.mode !== "ai") return analisisTiruanBerkas;
  return async ({ file, storage, code }) => {
    const bytes = await storage.unduh(file.storage_path);
    return prediksiBerkas(bytes, cfg, { ref: `${code}/${file.idx}` });
  };
}

let antrian = null;

export function getAntrian() {
  if (!antrian) {
    const cfg = konfigurasiAnalisis();
    const analisis = buatPenganalisis(cfg);
    antrian = buatAntrian({
      konkurensi: cfg.konkurensi,
      proses: (code) => prosesAnalisis(getRepo(), getStorage(), code, { analisis }),
    });
  }
  return antrian;
}

/** Mengganti antrian, hanya untuk pengujian. */
export function setAntrian(a) {
  antrian = a;
}

export const jadwalkan = (code) => getAntrian().jadwalkan(code);

/**
 * Menjadwalkan ulang pesanan berstatus "dihitung" yang tidak sedang diproses.
 * Saat server start: semuanya (proses sebelumnya mati saat restart).
 * Saat penyapu berjalan: hanya yang macet lebih dari ANALISIS_MACET_MENIT.
 */
export async function pulihkanAnalisis({ repo = getRepo(), q = getAntrian(), cfg = konfigurasiAnalisis(), sekarang = () => new Date(), hanyaMacet = false } = {}) {
  const sebelum = hanyaMacet ? new Date(sekarang().getTime() - cfg.macetMenit * 60_000).toISOString() : null;
  const rows = await repo.listByStatusAnalisis("dihitung", { sebelum });
  let n = 0;
  for (const o of rows) if (!q.adaDiAntrian(o.code) && q.jadwalkan(o.code)) n++;
  return n;
}

/** Menghapus pesanan yang tidak pernah diunggah dalam PESANAN_KEDALUWARSA_JAM beserta berkasnya (hemat kapasitas Supabase). */
export async function hapusPesananKedaluwarsa({ repo = getRepo(), storage = getStorage(), cfg = konfigurasiAnalisis(), sekarang = () => new Date() } = {}) {
  const sebelum = new Date(sekarang().getTime() - cfg.kedaluwarsaJam * 3_600_000).toISOString();
  const rows = await repo.listByStatusAnalisis("menunggu_upload", { sebelum });
  for (const o of rows) {
    const paths = (o.order_files ?? []).map((f) => f.storage_path);
    if (paths.length) await storage.hapus(paths); // bisa saja sebagian sudah terunggah
    await repo.deleteOrder(o.id);
  }
  return rows.length;
}

/** Menjalankan pemulihan + pembersihan secara berkala. Mengembalikan fungsi untuk menghentikannya. */
export function mulaiPenyapu({ intervalMs = 5 * 60_000, log = console } = {}) {
  const sapu = async () => {
    try {
      const dipulihkan = await pulihkanAnalisis({ hanyaMacet: true });
      const dihapus = await hapusPesananKedaluwarsa();
      if (dipulihkan || dihapus) log.info?.(`[penyapu] ${dipulihkan} analisis macet dijadwalkan ulang, ${dihapus} pesanan kedaluwarsa dihapus`);
    } catch (err) {
      log.error?.("[penyapu] gagal:", err.message);
    }
  };
  const t = setInterval(sapu, intervalMs);
  t.unref();
  return () => clearInterval(t);
}
