// Pelanggan tanpa akun dikenali lewat header X-Client-Id berisi UUID dari browser (keputusan mentor).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function bacaKlien(req) {
  const id = req.get("X-Client-Id")?.trim();
  return id && UUID.test(id) ? id.toLowerCase() : null;
}

export function wajibKlien(req, res, next) {
  const mentah = req.get("X-Client-Id");
  if (!mentah || !mentah.trim()) {
    return res.status(400).json({ message: "Header X-Client-Id tidak ditemukan. Pastikan header dikirim dengan nama persis X-Client-Id." });
  }
  const id = bacaKlien(req);
  if (!id) {
    const contoh = JSON.stringify(mentah.slice(0, 60));
    return res.status(400).json({ message: `Header X-Client-Id harus berisi UUID tanpa tanda kutip, mis. 3f2b9c1e-7a4d-4e8b-9c2f-1a2b3c4d5e6f. Diterima: ${contoh}.` });
  }
  req.clientId = id;
  next();
}
