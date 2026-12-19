import { waktuAmbil } from "../lib/jam.js";
import { ambilHalaman } from "../lib/halaman.js";
/*
  Penghubung front end -> backend Express (kontrak: docs/api/endpoint-backend.md).
  Respons backend diterjemahkan ke bentuk pesanan yang dipakai komponen React.
*/
const statusUI = (o) =>
  o.status === "selesai" ? "selesai"
  : o.tahap ? o.tahap
  : o.statusAnalisis === "siap" ? (o.buktiAt ? "menunggu" : "draft")
  : o.statusAnalisis === "gagal" ? "gagal"
  : o.statusAnalisis === "menunggu_upload" ? "belumupload"
  : "menghitung";

const fmtAmbil = (iso) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const keUI = (o) => ({
  bind: o.jilid || "none",
  sides: o.sisi || "1",
  modeWarna: o.modeWarna || "auto",
  perBerkas: o.harga?.perBerkas ?? null,
  pickupLabel: o.ambilAt ? fmtAmbil(o.ambilAt) : null,
  rincian: o.harga?.rincian ?? null,
  hargaFinal: o.harga?.final ?? null,
  saran: (o.berkas || []).filter((b) => b.saran).map((b) => ({ nama: b.nama, teks: b.saran })),
  code: o.code,
  status: statusUI(o),
  analisis: o.statusAnalisis,
  pesan: o.pesanAnalisis,
  name: o.nama,
  wa: o.noWa,
  size: o.jenisKertas,
  copies: o.rangkap,
  laminating: o.laminating,
  note: o.catatan,
  payMethod: o.metodeBayar,
  hasProof: !!o.buktiAt,
  adminNote: o.catatanAdmin ?? o.alasanTolak ?? "",
  pages: o.totalHalaman,
  total: o.harga ? (o.harga.final ?? o.harga.estimasi) : null,
  files: (o.berkas || []).map((b) => ({ idx: b.idx, name: b.nama, size: b.ukuran, pages: b.jumlahHalaman, ada: b.uploadSelesai, halaman: b.halaman || [] })),
  createdAt: o.createdAt,
});

async function unggah(signedUrl, file, type = "application/pdf") {
  const fd = new FormData();
  fd.append("cacheControl", "3600");
  fd.append("", new File([file], file.name, { type }));
  let res;
  try { res = await fetch(signedUrl, { method: "PUT", body: fd }); }
  catch { throw new Error(`Gagal mengunggah ${file.name}. Cek koneksimu.`); }
  if (!res.ok) throw new Error(`Gagal mengunggah ${file.name} (${res.status}).`);
}

export function buatLiveApi(http) {
  return {
    isDemo: false,
    login: (username, password) => http("POST", "/auth/login", { username, password }),
    async getConfig() {
      const [d, h] = await Promise.all([http("GET", "/config"), http("GET", "/harga").catch(() => null)]);
      let prices;
      if (h) {
        prices = { bw: {}, color: {}, bind: { none: 0, ...h.jilid } };
        for (const [n, k] of Object.entries(h.tarif)) {
          prices.bw[n] = Math.ceil(k.bw_harga / k.bw_per_lembar);
          prices.color[n] = Math.min(...Object.values(k.warna));
        }
      }
      return { ...d, shop: { ...d.shop, ...(h ? { prices, laminating: h.laminating_per_lembar } : {}) }, qrisUrl: d.shop.qris || null };
    },
    saveShop: (s) => http("PUT", "/config", { name: s.name, address: s.address, wa: s.wa, open: s.open, close: s.close, mode: s.mode, pay: s.pay, qris: s.qris }),

    async sendProof(code, blob, method) {
      const u = await http("POST", `/orders/${code}/bukti-url`);
      await unggah(u.signedUrl, new File([blob], "bukti.jpg"), "image/jpeg");
      const o = keUI(await http("POST", `/orders/${code}/bukti-selesai`, { metode: method }));
      return { ...o, ai: { manual: true, note: "Buktimu sudah terkirim. Admin akan mengeceknya." } };
    },
    async createOrder(_uid, f, files) {
      /* Halaman yang dikecualikan dibuang dari PDF sebelum diunggah, jadi AI tidak pernah membacanya. */
      const dipilih = [], info = [];
      for (const x of files) {
        if (x.range?.trim()) {
          const r = await ambilHalaman(x.file, x.range);
          dipilih.push({ file: r.file, pages: r.pages });
          info.push(`${x.file.name}: halaman ${r.label}`);
        } else dipilih.push({ file: x.file, pages: x.pages });
      }
      files = dipilih;
      if (f.orient === "portrait" || f.orient === "landscape") info.push(`Orientasi: ${f.orient === "portrait" ? "potret" : "lanskap"}`);
      const catatan = [...info, f.note.trim()].filter(Boolean).join(" | ").slice(0, 500);
      const o = await http("POST", "/orders", {
        nama: f.name, noWa: f.wa, jenisKertas: f.size, rangkap: f.copies, laminating: !!f.laminating, catatan: catatan || null, jilid: f.bind, sisi: f.sides, ...(f.modeWarna === "bw" ? { modeWarna: "bw" } : {}), ambilAt: waktuAmbil(f),
        berkas: files.map((x) => ({ nama: x.file.name, ukuran: x.file.size, jumlahHalaman: Math.min(300, Math.max(1, +x.pages || 1)) })),
      });
      for (const u of o.upload) await unggah(u.signedUrl, files[u.idx].file);
      return keUI(await http("POST", `/orders/${o.code}/upload-selesai`));
    },
    async myOrders() {
      return (await http("GET", "/orders/mine")).map(keUI).filter((o) => o.status !== "belumupload");
    },
    async listOrders() {
      const semua = [];
      for (let offset = 0; offset < 5000; offset += 100) {
        const r = await http("GET", `/orders?limit=100&offset=${offset}`);
        semua.push(...r.data);
        if (!r.data.length || semua.length >= r.total) break;
      }
      return semua.map(keUI).filter((o) => o.status !== "belumupload");
    },
    async updateOrder(code, patch) {
      const body = {};
      if (patch.status === "selesai") body.status = "selesai";
      else if (patch.status) body.tahap = patch.status;
      if ("adminNote" in patch) body.catatanAdmin = patch.adminNote;
      return keUI(await http("PATCH", `/orders/${code}`, body));
    },
    detail: async (code) => keUI(await http("GET", `/orders/${code}`)),
    setHargaFinal: async (code, n) => keUI(await http("PATCH", `/orders/${code}`, { hargaFinal: n })),
    getHarga: () => http("GET", "/harga"),
    saveHarga: (h) => http("PUT", "/harga", h),
    resetPin: (noWa, pin) => http("POST", "/akun/reset", { noWa, pin }),
    fileLama: () => http("GET", "/perawatan/file-lama"),
    hapusFileLama: () => http("POST", "/perawatan/file-lama", {}),
    retry: (code) => http("POST", `/orders/${code}/analisis-ulang`),
    async fileUrl(code, kind) {
      const bukti = kind === "proof";
      const { url } = await http("GET", bukti ? `/orders/${code}/bukti` : `/orders/${code}/berkas/${kind.slice(1)}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error("Berkas tidak bisa dimuat");
      const blob = new Blob([await res.arrayBuffer()], { type: bukti ? "image/jpeg" : "application/pdf" });
      return { url: URL.createObjectURL(blob), type: blob.type };
    },

    /* Chatbot FAQ (backend meneruskan ke ai-service /chat; kunci tidak pernah sampai ke browser) */
    chatKirim: (pesan) => http("POST", "/chat", { pesan }),
    async chatRiwayat() { return (await http("GET", "/chat/riwayat")).pesan; },
    chatHapus: () => http("DELETE", "/chat/riwayat"),

    akunDaftar: (noWa, pin) => http("POST", "/akun/daftar", { noWa, pin }),
    akunMasuk: (noWa, pin) => http("POST", "/akun/masuk", { noWa, pin }),

    async listExpenses() {
      return (await http("GET", "/expenses")).map((e) => ({ id: e.id, d: e.tanggal, n: e.keterangan, amt: e.jumlah }));
    },
    addExpense: (e) => http("POST", "/expenses", { tanggal: e.d, keterangan: e.n, jumlah: Math.round(e.amt) }),
    deleteExpense: (id) => http("DELETE", `/expenses/${id}`),
    async getInventory() { return (await http("GET", "/stok")).items; },
    saveInventory: (items) => http("PUT", "/stok", { items }),
  };
}
