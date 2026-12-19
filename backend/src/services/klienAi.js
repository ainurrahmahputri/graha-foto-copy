/*
  Klien layanan model analisis warna (ai-service, FastAPI).

  Format layanan saat ini (ai-service/app/main.py):
    POST {AI_URL}/predict   multipart, field "file" (nama berakhiran .pdf)
    200 -> { nama_file, total_halaman, rincian: [{ halaman, persen_warna, kelas_tarif, confidence }] }
    error -> { detail: "..." }   (400 file tidak didukung/kosong, 422 file rusak)
  Format kontrak (docs/api/kontrak-layanan-analisis.md) juga diterima:
    { jumlahHalaman, halaman: [{ no, persenWarna, kelasWarna }] }

  Gangguan sementara (jaringan, timeout, 429, 5xx) dicoba ulang dengan jeda;
  file yang ditolak model (400/413/422) dan kunci yang ditolak (401/403) tidak dicoba ulang.
*/

export class AnalisisError extends Error {
  /**
   * @param {string} message      detail untuk log server
   * @param {object} o
   * @param {string} o.pesanPengguna pesan yang aman ditampilkan ke pelanggan/admin
   * @param {boolean} o.sementara   true bila gangguan sementara (boleh dicoba ulang nanti)
   */
  constructor(message, { pesanPengguna, sementara = false, status = null } = {}) {
    super(message);
    this.name = "AnalisisError";
    this.pesanPengguna = pesanPengguna ?? "Analisis berkas gagal. Silakan hubungi admin.";
    this.sementara = sementara;
    this.status = status;
  }
}

export const PESAN = Object.freeze({
  pdfRusak: "PDF tidak bisa dibaca oleh sistem (mungkin rusak atau terkunci password). Silakan unggah ulang berkas lain.",
  tidakTersedia: "Layanan analisis warna sedang tidak tersedia. Admin akan menindaklanjuti pesananmu.",
  hasilTidakValid: "Hasil analisis warna tidak valid. Admin akan memeriksa pesananmu.",
  gagalUmum: "Analisis berkas gagal. Admin akan menindaklanjuti pesananmu.",
  terlaluBanyakHalaman: (maks) => `PDF melebihi batas ${maks} halaman. Silakan pecah menjadi beberapa berkas.`,
});

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

/** Mengubah respons layanan (format ai-service atau format kontrak) ke bentuk internal. */
export function normalisasiRespons(json) {
  if (!json || typeof json !== "object") throw new Error("respons bukan objek JSON");
  if (Array.isArray(json.rincian)) {
    return {
      jumlahHalaman: json.total_halaman,
      ...(typeof json.saran === "string" && json.saran.trim() ? { saran: json.saran.trim().slice(0, 1500) } : {}),
      halaman: json.rincian.map((r) => ({ noHalaman: r?.halaman, persenWarna: r?.persen_warna, kelasWarna: r?.kelas_tarif, confidence: r?.confidence })),
    };
  }
  if (Array.isArray(json.halaman)) {
    return {
      jumlahHalaman: json.jumlahHalaman,
      halaman: json.halaman.map((r) => ({ noHalaman: r?.no ?? r?.noHalaman, persenWarna: r?.persenWarna, kelasWarna: r?.kelasWarna, confidence: r?.confidence })),
    };
  }
  throw new Error("respons tidak memuat rincian halaman");
}

/**
 * Mengirim satu berkas PDF ke layanan model.
 * @returns {Promise<{ jumlahHalaman: number, halaman: Array }>}
 */
export async function prediksiBerkas(bytes, cfg, { ref = "", fetchImpl = fetch, tunggu = tidur, log = console } = {}) {
  let terakhir;
  for (let coba = 1; coba <= cfg.maksPercobaan; coba++) {
    try {
      return await satuPercobaan(bytes, cfg, fetchImpl);
    } catch (err) {
      terakhir = err;
      const bolehUlang = !(err instanceof AnalisisError) || err.sementara;
      log.warn?.(`[analisis] ${ref} percobaan ${coba}/${cfg.maksPercobaan} gagal: ${err.message}`);
      if (!bolehUlang || coba === cfg.maksPercobaan) break;
      await tunggu(cfg.jedaUlangMs[Math.min(coba - 1, cfg.jedaUlangMs.length - 1)]);
    }
  }
  if (terakhir instanceof AnalisisError) throw terakhir;
  throw new AnalisisError(`layanan AI tidak bisa dihubungi: ${terakhir?.message}`, { pesanPengguna: PESAN.tidakTersedia, sementara: true });
}

async function satuPercobaan(bytes, cfg, fetchImpl) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/pdf" }), "berkas.pdf");
  const headers = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {};
  const ctrl = new AbortController();
  const jam = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
  let res;
  try {
    res = await fetchImpl(`${cfg.url}/predict`, { method: "POST", body: form, headers, signal: ctrl.signal });
  } catch (err) {
    const pesan = err.name === "AbortError" ? `tidak menjawab dalam ${cfg.timeoutMs} ms` : err.message;
    throw new AnalisisError(`layanan AI: ${pesan}`, { pesanPengguna: PESAN.tidakTersedia, sementara: true });
  } finally {
    clearTimeout(jam);
  }

  const teks = await res.text();
  let json = null;
  try { json = teks ? JSON.parse(teks) : null; } catch { /* bukan JSON */ }
  const detail = json?.detail ?? json?.message ?? teks.slice(0, 200);

  if (res.ok) {
    try {
      return normalisasiRespons(json);
    } catch (err) {
      throw new AnalisisError(`respons layanan AI tidak sesuai format: ${err.message}`, { pesanPengguna: PESAN.hasilTidakValid, status: res.status });
    }
  }
  if ([400, 413, 415, 422].includes(res.status)) {
    throw new AnalisisError(`layanan AI menolak berkas (${res.status}): ${detail}`, { pesanPengguna: PESAN.pdfRusak, status: res.status });
  }
  if ([401, 403].includes(res.status)) {
    throw new AnalisisError(`layanan AI menolak akses (${res.status}); periksa AI_API_KEY`, { pesanPengguna: PESAN.tidakTersedia, status: res.status });
  }
  // 404 (alamat salah), 408, 429, 5xx: anggap gangguan sementara
  throw new AnalisisError(`layanan AI error ${res.status}: ${detail}`, { pesanPengguna: PESAN.tidakTersedia, sementara: res.status !== 404, status: res.status });
}

/** Cek layanan hidup (GET {AI_URL}/), untuk GET /api/health/ai. */
export async function cekLayananAi(cfg, { fetchImpl = fetch, timeoutMs = 5_000 } = {}) {
  const ctrl = new AbortController();
  const jam = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${cfg.url}/`, { signal: ctrl.signal });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, model: json.model ?? null };
  } catch (err) {
    return { ok: false, status: null, model: null, error: err.name === "AbortError" ? "timeout" : err.message };
  } finally {
    clearTimeout(jam);
  }
}
