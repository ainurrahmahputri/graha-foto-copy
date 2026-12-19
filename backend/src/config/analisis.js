/*
  Konfigurasi analisis warna (Tahap 7).
  - ANALISIS_MODE=ai     : memanggil layanan model (ai-service, POST {AI_URL}/predict)
  - ANALISIS_MODE=tiruan : analisis tiruan, untuk pengembangan tanpa layanan AI
  Bila ANALISIS_MODE kosong: "ai" kalau AI_URL diisi, selain itu "tiruan".
*/
const angka = (v, bawaan, min, maks) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= maks ? n : bawaan;
};

export function konfigurasiAnalisis(env = process.env) {
  const url = (env.AI_URL || "").trim().replace(/\/+$/, "");
  const mode = (env.ANALISIS_MODE || (url ? "ai" : "tiruan")).trim();
  const masalah = [];
  if (!["ai", "tiruan"].includes(mode)) masalah.push('ANALISIS_MODE harus "ai" atau "tiruan"');
  if (mode === "ai" && !/^https?:\/\/[^/\s]+/.test(url)) masalah.push("ANALISIS_MODE=ai butuh AI_URL, mis. https://nama-layanan.up.railway.app");
  return {
    mode,
    url,
    apiKey: (env.AI_API_KEY || "").trim(),                                  // dikirim sebagai Bearer bila diisi
    timeoutMs: angka(env.AI_TIMEOUT_MS, 90_000, 1_000, 600_000),            // per percobaan, per berkas
    timeoutChatMs: angka(env.AI_TIMEOUT_CHAT_MS, 20_000, 1_000, 120_000),    // chatbot: pelanggan menunggu, jadi lebih singkat
    maksPercobaan: angka(env.AI_MAKS_PERCOBAAN, 3, 1, 5),                    // termasuk percobaan pertama
    jedaUlangMs: [1_000, 3_000, 6_000, 10_000],
    konkurensi: angka(env.ANALISIS_KONKURENSI, 2, 1, 10),                    // pesanan yang dianalisis bersamaan
    ambangConfidence: angka(env.AMBANG_CONFIDENCE, 0.6, 0, 1),               // di bawah ini: ditandai perlu dicek admin
    macetMenit: angka(env.ANALISIS_MACET_MENIT, 15, 1, 1440),                // "dihitung" lebih lama dari ini: dijadwalkan ulang
    kedaluwarsaJam: angka(env.PESANAN_KEDALUWARSA_JAM, 24, 1, 720),          // "menunggu_upload" lebih lama dari ini: dihapus
    masalah,
  };
}
