import { Router } from "express";
import { konfigurasiAnalisis } from "../config/analisis.js";
import { batasChat } from "../middleware/batasPermintaan.js";
import { bacaKlien, wajibKlien } from "../middleware/klien.js";
import { getRepo } from "../repositories/index.js";
import { tanyaChat, validasiPesanChat } from "../services/klienChat.js";

const router = Router();
const RIWAYAT_DEFAULT = 50;

// Riwayat milik perangkat ini (X-Client-Id), terlama dulu. Pelanggan lain tidak bisa membukanya.
router.get("/riwayat", wajibKlien, async (req, res) => {
  const baris = await getRepo().listChat(req.clientId, RIWAYAT_DEFAULT);
  res.json({ pesan: baris.map((b) => ({ id: b.id, peran: b.peran, isi: b.isi, intent: b.intent ?? null, sumber: b.sumber ?? [], waktu: b.created_at })) });
});

router.delete("/riwayat", wajibKlien, async (req, res) => {
  await getRepo().deleteChat(req.clientId);
  res.status(204).end();
});

// Chatbot FAQ (harga, layanan, cara pesan). Publik, dibatasi per IP. Jawaban dari ai-service POST /chat.
// Bila X-Client-Id valid, pertanyaan dan jawaban disimpan sebagai riwayat; gagal menyimpan tidak menggagalkan jawaban.
router.post("/", batasChat(), async (req, res) => {
  const pesan = validasiPesanChat(req.body);
  const hasil = await tanyaChat(pesan, konfigurasiAnalisis());
  const klien = bacaKlien(req);
  if (klien) {
    try {
      await getRepo().insertChat([
        { client_id: klien, peran: "user", isi: pesan },
        { client_id: klien, peran: "bot", isi: hasil.jawaban, intent: hasil.intent || null, sumber: hasil.sumber },
      ]);
    } catch (err) {
      console.warn(`[chat] riwayat tidak tersimpan: ${err.message}`);
    }
  }
  res.json(hasil);
});

export default router;
