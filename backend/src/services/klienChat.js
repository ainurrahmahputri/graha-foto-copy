/*
  Klien chatbot FAQ (ai-service, FastAPI).

  Format layanan (ai-service/app/main.py):
    POST {AI_URL}/chat   JSON { pesan }   (header Authorization: Bearer AI_API_KEY)
    200 -> { intent, jawaban, sumber: ["01_tarif_dan_pembulatan.md", ...] }
    error -> { detail }   (401 kunci salah, 422 gagal diproses, 429 kuota harian habis, 503 indeks RAG/Gemini belum siap)

  Kunci Gemini dan kunci layanan hanya ada di server; frontend memanggil backend ini saja.
  Chat tidak diulang otomatis: pelanggan sedang menunggu, jadi gagal cepat dengan pesan yang jelas.
*/
import { ValidasiError } from "../utils/errors.js";

export const PESAN_CHAT = Object.freeze({
  tidakTersedia: "Chatbot sedang tidak tersedia. Silakan hubungi admin toko lewat WhatsApp.",
  ramai: "Chatbot sedang ramai. Coba lagi beberapa saat lagi atau hubungi admin toko.",
  belumAktif: "Chatbot belum diaktifkan di server ini.",
  tidakValid: "Jawaban chatbot tidak valid. Silakan hubungi admin toko.",
});

export const MAKS_PESAN_CHAT = 500;
export const MAKS_JAWABAN_CHAT = 1500;

// Error yang pesannya aman ditampilkan ke pelanggan (middleware/error.js menampilkan bila expose = true).
function galat(status, message, detail) {
  const e = new ValidasiError(message, status);
  e.expose = true;
  if (detail) e.detail = detail;
  return e;
}

/** Merapikan dan memeriksa pesan dari pelanggan. Mengembalikan teks bersih atau melempar ValidasiError 400. */
export function validasiPesanChat(body) {
  const mentah = body?.pesan;
  if (typeof mentah !== "string") throw new ValidasiError("Field pesan wajib berupa teks.");
  // buang karakter kontrol (kecuali spasi/baris baru) dan rapikan spasi berlebih
  const pesan = mentah.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!pesan) throw new ValidasiError("Pesan tidak boleh kosong.");
  if (pesan.length > MAKS_PESAN_CHAT) throw new ValidasiError(`Pesan terlalu panjang (maksimal ${MAKS_PESAN_CHAT} karakter).`);
  return pesan;
}

/**
 * Mengirim satu pertanyaan ke chatbot ai-service.
 * @returns {Promise<{ jawaban: string, intent: string, sumber: string[] }>}
 */
export async function tanyaChat(pesan, cfg, { fetchImpl = fetch, log = console } = {}) {
  if (cfg.mode !== "ai") throw galat(503, PESAN_CHAT.belumAktif);

  const headers = { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) };
  const ctrl = new AbortController();
  const jam = setTimeout(() => ctrl.abort(), cfg.timeoutChatMs);
  let res;
  try {
    res = await fetchImpl(`${cfg.url}/chat`, { method: "POST", headers, body: JSON.stringify({ pesan }), signal: ctrl.signal });
  } catch (err) {
    log.warn?.(`[chat] layanan AI tidak bisa dihubungi: ${err.name === "AbortError" ? "timeout" : err.message}`);
    throw galat(503, PESAN_CHAT.tidakTersedia);
  } finally {
    clearTimeout(jam);
  }

  const teks = await res.text();
  let json = null;
  try { json = teks ? JSON.parse(teks) : null; } catch { /* bukan JSON */ }

  if (!res.ok) {
    const detail = json?.detail ?? teks.slice(0, 200);
    log.warn?.(`[chat] layanan AI membalas ${res.status}: ${detail}`);
    if (res.status === 429) throw galat(429, PESAN_CHAT.ramai);
    throw galat(503, PESAN_CHAT.tidakTersedia); // 401/403 (kunci), 422, 503, 5xx: detail hanya untuk log
  }

  const jawaban = typeof json?.jawaban === "string" ? json.jawaban.trim() : "";
  if (!jawaban) {
    log.warn?.("[chat] respons layanan AI tidak memuat jawaban");
    throw galat(503, PESAN_CHAT.tidakValid);
  }
  return {
    jawaban: jawaban.slice(0, MAKS_JAWABAN_CHAT),
    intent: typeof json.intent === "string" ? json.intent.slice(0, 60) : "",
    sumber: Array.isArray(json.sumber) ? json.sumber.filter((s) => typeof s === "string").slice(0, 5) : [],
  };
}
