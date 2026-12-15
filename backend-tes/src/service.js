/* Aturan bisnis. Tidak tahu soal Express maupun Supabase, jadi mudah dites. */
import crypto from "node:crypto";
import { signJwt, verifyJwt, verifyPassword, safeEqual } from "./security.js";
import { mergeShop, calcTotal, COLORS, SIZES, SIDES, BINDS, PICKUPS } from "./pricing.js";

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const bad = (m) => new HttpError(400, m);

const MB = 1024 * 1024;
const MAX_DOC = 2.5 * MB; // berkas non-gambar, sama dengan batas di front end
const MAX_IMG = 10 * MB;
const MAX_PROOF = 5 * MB;
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/* Jenis berkas ditentukan dari ekstensi, bukan dari kiriman browser (supaya tidak bisa menyamar jadi HTML). */
const TYPES = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", heic: "image/heic",
};
const IMG_PROOF = ["image/jpeg", "image/png", "image/webp"];
const STATUSES = ["menghitung", "draft", "menunggu", "dikonfirmasi", "dicetak", "siap", "selesai", "ditolak"];
const TRANSITIONS = {
  menghitung: ["ditolak"],
  draft: ["ditolak"],
  menunggu: ["dikonfirmasi", "ditolak"],
  dikonfirmasi: ["dicetak", "ditolak"],
  dicetak: ["siap", "ditolak"],
  siap: ["selesai", "ditolak"],
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const oneOf = (v, list, msg) => {
  if (!list.includes(v)) throw bad(msg);
  return v;
};
const publicOrder = ({ clientId, ...o }) => o; // ID perangkat tidak ikut keluar
const dayLabel = (off) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long" })
    .format(new Date(Date.now() + off * 864e5));
const genCode = () => {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date()).replaceAll("-", "").slice(2);
  let r = "";
  for (let i = 0; i < 4; i++) r += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return `GFC-${ymd}-${r}`;
};

export function createService({ repo, config, ai }) {
  const shopNow = async () => mergeShop((await repo.getShopConfig()).shop);

  async function finishPricing(order, fileData, fallbackTotal) {
    let total = null;
    try {
      total = await ai.priceOrder({ order, files: fileData.map((f, i) => ({ ...f, name: order.files[i].name })) });
    } catch { /* jatuh ke tarif tetap */ }
    try {
      await repo.updateOrder(order.code, { total: total ?? fallbackTotal, status: "draft" });
    } catch (e) {
      console.error("Gagal menyimpan harga pesanan", order.code, e.message);
    }
  }

  return {
    /* ---------- auth ---------- */
    login(username, password) {
      const userOk = safeEqual(username ?? "", config.adminUser);
      const passOk = verifyPassword(password ?? "", config.adminPasswordHash);
      if (!(userOk && passOk)) throw new HttpError(401, "Nama atau password salah.");
      return { token: signJwt({ sub: config.adminUser, role: "admin" }, config.jwtSecret) };
    },
    verifyAdmin(token) {
      const p = verifyJwt(token, config.jwtSecret);
      return p && p.role === "admin" ? p : null;
    },

    /* ---------- konfigurasi toko ---------- */
    async getConfig() {
      const c = await repo.getShopConfig();
      return { shop: mergeShop(c.shop), photoUrl: c.photoUrl, qrisUrl: c.qrisUrl };
    },
    async saveShop(body) {
      if (!body || typeof body !== "object") throw bad("Data toko tidak valid.");
      const shop = mergeShop(body);
      await repo.saveShop(shop);
      return shop;
    },
    async setAsset(kind, file) {
      if (!file) throw bad("Pilih gambar dulu.");
      if (!IMG_PROOF.includes(file.mimetype)) throw bad("Gambar harus berformat JPEG, PNG, atau WebP.");
      await repo.setAsset(kind, file.buffer, file.mimetype);
      return {};
    },
    async clearAsset(kind) {
      await repo.clearAsset(kind);
    },

    /* ---------- pesanan pelanggan ---------- */
    async createOrder({ clientId, rawData, files }) {
      if (!clientId) throw bad("Identitas perangkat tidak ditemukan.");
      let d;
      try { d = typeof rawData === "string" ? JSON.parse(rawData) : rawData; } catch { d = null; }
      if (!d || typeof d !== "object") throw bad("Data pesanan tidak valid.");

      const name = str(d.name, 80);
      if (!name) throw bad("Nama pemesan wajib diisi.");
      const color = oneOf(d.color, COLORS, "Pilihan warna tidak valid.");
      const size = oneOf(d.size, SIZES, "Ukuran kertas tidak valid.");
      const sides = oneOf(String(d.sides), SIDES, "Pilihan sisi cetak tidak valid.");
      const bind = oneOf(d.bind, BINDS, "Pilihan jilid tidak valid.");
      const pickup = oneOf(d.pickup, PICKUPS, "Waktu ambil tidak valid.");
      const copies = Number(d.copies);
      if (!Number.isInteger(copies) || copies < 1 || copies > 999) throw bad("Jumlah salinan harus 1 sampai 999.");
      if (!Array.isArray(d.files) || !files.length || files.length > 10 || d.files.length !== files.length)
        throw bad("Berkas pesanan tidak lengkap (1 sampai 10 berkas).");

      const meta = [], fileData = [];
      files.forEach((f, i) => {
        const fname = str(d.files[i]?.name, 120) || str(f.originalname, 120) || `berkas-${i + 1}`;
        const type = TYPES[(fname.split(".").pop() || "").toLowerCase()];
        if (!type) throw bad(`${fname}: jenis berkas tidak didukung (PDF, Word, atau gambar).`);
        const isImg = type.startsWith("image/");
        if (f.buffer.length > (isImg ? MAX_IMG : MAX_DOC))
          throw new HttpError(413, `${fname} terlalu besar (maks. ${isImg ? "10" : "2,5"} MB).`);
        const pages = Number(d.files[i]?.pages);
        if (!Number.isInteger(pages) || pages < 1 || pages > 5000) throw bad(`${fname}: jumlah halaman tidak valid.`);
        meta.push({ name: fname, type, size: f.buffer.length, pages });
        fileData.push({ buffer: f.buffer, type });
      });

      const fallback = calcTotal({ files: meta, color, size, copies, bind }, await shopNow());
      const useAi = ai.enabled;
      const order = {
        code: genCode(), clientId, name, wa: str(d.wa, 30), files: meta,
        color, size, sides, copies, bind, pickup,
        pickupLabel: dayLabel(pickup === "today" ? 0 : 1), note: str(d.note, 300),
        pages: fallback.pages, total: useAi ? null : fallback.total, status: useAi ? "menghitung" : "draft",
        hasProof: false, adminNote: "", createdAt: Date.now(),
      };
      await repo.insertOrder(order, fileData);
      if (useAi) setImmediate(() => finishPricing(order, fileData, fallback.total)); // harga menyusul di latar belakang
      return publicOrder(order);
    },

    async myOrders(clientId) {
      if (!clientId) return [];
      return (await repo.listOrders({ clientId })).map(publicOrder);
    },

    async sendProof({ code, clientId, method, file }) {
      const o = await repo.getOrder(code);
      if (!o) throw new HttpError(404, "Pesanan tidak ditemukan.");
      if (!clientId || o.clientId !== clientId) throw new HttpError(403, "Pesanan ini bukan milikmu.");
      if (o.status === "menghitung") throw new HttpError(409, "Harga masih dihitung. Tunggu sebentar.");
      if (o.status !== "draft") throw new HttpError(409, "Pesanan ini sudah dibayar.");
      oneOf(method, ["qris", "ewallet", "bank"], "Metode pembayaran tidak valid.");
      if (!file) throw bad("Upload bukti bayar dulu.");
      if (!IMG_PROOF.includes(file.mimetype)) throw bad("Bukti harus berupa gambar (JPEG, PNG, atau WebP).");
      if (file.buffer.length > MAX_PROOF) throw new HttpError(413, "Gambar bukti terlalu besar (maks. 5 MB).");

      const r = await ai.checkProof({ buffer: file.buffer, type: file.mimetype, total: o.total });
      if (!r.ok) throw new HttpError(422, "Bukti belum sesuai", { reasons: r.reasons });

      await repo.saveProof(code, file.buffer, file.mimetype);
      const upd = await repo.updateOrder(code, {
        status: "menunggu", payMethod: method, paidAt: Date.now(), hasProof: true, ai: r.ai,
      });
      return publicOrder(upd);
    },

    /* ---------- pesanan admin ---------- */
    async listOrders(status) {
      if (status !== undefined) oneOf(status, STATUSES, "Status tidak dikenal.");
      return (await repo.listOrders({ status })).map(publicOrder);
    },
    async updateOrder(code, patch) {
      const o = await repo.getOrder(code);
      if (!o) throw new HttpError(404, "Pesanan tidak ditemukan.");
      if (!patch || typeof patch !== "object") throw bad("Data perubahan tidak valid.");
      const out = {};
      if (patch.adminNote !== undefined) {
        if (typeof patch.adminNote !== "string") throw bad("Catatan harus berupa teks.");
        out.adminNote = patch.adminNote.trim().slice(0, 500);
      }
      if (patch.status !== undefined) {
        oneOf(patch.status, STATUSES, "Status tidak dikenal.");
        if (patch.status !== o.status) {
          if (!(TRANSITIONS[o.status] || []).includes(patch.status))
            throw new HttpError(409, `Status tidak bisa diubah dari "${o.status}" ke "${patch.status}".`);
          out.status = patch.status;
          out[patch.status + "At"] = Date.now();
        }
      }
      if (patch.status === undefined && patch.adminNote === undefined) throw bad("Tidak ada yang diubah.");
      return publicOrder(Object.keys(out).length ? await repo.updateOrder(code, out) : o);
    },
    async getFile(code, idx) {
      if (!Number.isInteger(idx) || idx < 0) throw new HttpError(404, "Berkas tidak ditemukan.");
      const f = await repo.getFile(code, idx);
      if (!f) throw new HttpError(404, "Berkas tidak ditemukan.");
      return f;
    },
    async getProof(code) {
      const f = await repo.getProof(code);
      if (!f) throw new HttpError(404, "Bukti bayar tidak ditemukan.");
      return f;
    },

    /* ---------- stok ---------- */
    getInventory: () => repo.getInventory(),
    async saveInventory(body) {
      const raw = body?.items;
      if (!Array.isArray(raw) || raw.length > 200) throw bad("Daftar stok tidak valid.");
      const num = (v) => (Number.isFinite(+v) && +v >= 0 ? Math.min(Math.round(+v), 1_000_000) : 0);
      const items = raw.map((x) => {
        const n = str(x?.n, 80);
        if (!n) throw bad("Nama barang tidak boleh kosong.");
        return { n, q: num(x.q), min: num(x.min) };
      });
      await repo.saveInventory(items);
      return items;
    },

    /* ---------- keuangan ---------- */
    listExpenses: () => repo.listExpenses(),
    async addExpense(body) {
      const d = str(body?.d, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + "T00:00:00Z"))) throw bad("Tanggal harus berformat YYYY-MM-DD.");
      const n = str(body?.n, 120);
      if (!n) throw bad("Keterangan pengeluaran wajib diisi.");
      const amt = Number(body?.amt);
      if (!Number.isFinite(amt) || amt < 0 || amt > 1e12) throw bad("Jumlah pengeluaran tidak valid.");
      return repo.addExpense({ d, n, amt: Math.round(amt) });
    },
    async deleteExpense(id) {
      if (!UUID.test(id) || !(await repo.deleteExpense(id))) throw new HttpError(404, "Pengeluaran tidak ditemukan.");
    },

    /* ---------- perawatan ---------- */
    /* Pesanan yang tersangkut "menghitung" (misal server mati saat analisis) diberi harga tarif tetap. */
    async recoverStuck() {
      const stuck = await repo.listStuck(Date.now() - (config.aiTimeoutMs * 2 + 5000));
      if (!stuck.length) return 0;
      const shop = await shopNow();
      for (const o of stuck) await repo.updateOrder(o.code, { total: calcTotal(o, shop).total, status: "draft" });
      return stuck.length;
    },
  };
}
