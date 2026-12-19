/*
  Pembatas jumlah permintaan per alamat IP, disimpan di memori.
  Diambil dari backend-tes (Ainurrahmahputri). Cukup untuk satu server (Railway, 1 instance).
*/
export function batasPermintaan(maks, jendelaMs, pesan = "Terlalu banyak percobaan. Coba lagi sebentar.") {
  const catatan = new Map();
  setInterval(() => {
    const kini = Date.now();
    for (const [k, v] of catatan) if (v.reset <= kini) catatan.delete(k);
  }, jendelaMs).unref();
  return (req, res, next) => {
    const kini = Date.now();
    let c = catatan.get(req.ip);
    if (!c || c.reset <= kini) {
      c = { n: 0, reset: kini + jendelaMs };
      catatan.set(req.ip, c);
    }
    if (++c.n > maks) {
      res.set("Retry-After", String(Math.ceil((c.reset - kini) / 1000)));
      return res.status(429).json({ message: pesan });
    }
    next();
  };
}

// Batas per menit; bisa diubah lewat .env (mis. dinaikkan saat pengujian).
const perMenit = (nama, bawaan) => Number(process.env[nama]) || bawaan;
export const batasLogin = () => batasPermintaan(perMenit("BATAS_LOGIN_PER_MENIT", 10), 60_000, "Terlalu banyak percobaan login. Coba lagi dalam 1 menit.");
export const batasPesanan = () => batasPermintaan(perMenit("BATAS_PESANAN_PER_MENIT", 20), 60_000);
export const batasChat = () => batasPermintaan(perMenit("BATAS_CHAT_PER_MENIT", 10), 60_000, "Terlalu banyak pertanyaan. Coba lagi dalam 1 menit.");
