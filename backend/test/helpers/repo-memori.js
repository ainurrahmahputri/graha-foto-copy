/*
  Repo tiruan di memori dengan perilaku yang sama seperti repo Supabase,
  termasuk aturan penting dari schema.sql (kode unik, harga setelah analisis, selesai_at).
*/
import { randomUUID } from "node:crypto";

export function buatRepoMemori({ gagalInsertFiles = false, bentrokKode = 0, jedaMs = 0 } = {}) {
  const orders = [], files = [], pages = [];
  let toko = null;
  const keluar = [], akun = [], chat = [];
  let hargaToko = null, stok = null;
  let bentrok = bentrokKode;
  let jam = Date.parse("2026-12-15T02:00:00Z");
  const waktu = () => new Date((jam += 1000)).toISOString();
  const dupErr = () => Object.assign(new Error("duplicate key"), { code: "23505" });
  const cekAturan = (o) => {
    if (o.harga_estimasi != null && o.status_analisis !== "siap") throw new Error("harga_setelah_analisis");
    if ((o.status === "selesai") !== (o.selesai_at != null)) throw new Error("selesai_konsisten");
  };
  const gabung = (o, denganHalaman) => ({
    ...structuredClone(o),
    order_files: files.filter((f) => f.order_id === o.id).map((f) => ({
      ...structuredClone(f),
      ...(denganHalaman ? { order_pages: pages.filter((p) => p.file_id === f.id).map((p) => structuredClone(p)) } : {}),
    })),
  });

  const repo = {
    _data: { orders, files, pages },
    _jam: (iso) => { jam = Date.parse(iso); },
    async insertOrder(row) {
      if (bentrok > 0) { bentrok--; throw dupErr(); }
      if (orders.some((o) => o.code === row.code)) throw dupErr();
      const t = waktu();
      const o = { id: randomUUID(), user_id: null, status: "belum_selesai", status_analisis: "menunggu_upload", pesan_analisis: null,
        harga_estimasi: null, harga_mentah: null, rincian_harga: null, versi_tarif: null, harga_final: null, catatan_admin: null,
        created_at: t, updated_at: t, selesai_at: null, ...row };
      cekAturan(o);
      orders.push(o);
      return structuredClone(o);
    },
    async insertFiles(rows) {
      if (gagalInsertFiles) throw new Error("gagal menyimpan berkas");
      const baru = rows.map((r) => ({ id: randomUUID(), upload_selesai: false, ...r }));
      files.push(...baru);
      return structuredClone(baru);
    },
    async insertPages(rows) {
      for (const r of rows) {
        if (pages.some((p) => p.file_id === r.file_id && p.no_halaman === r.no_halaman)) throw dupErr();
        pages.push({ ...r });
      }
    },
    async updateOrder(id, patch) {
      const o = orders.find((x) => x.id === id);
      const baru = { ...o, ...patch, updated_at: waktu() };
      cekAturan(baru);
      Object.assign(o, baru);
      return structuredClone(o);
    },
    async updateFile(id, patch) {
      const f = files.find((x) => x.id === id);
      Object.assign(f, patch);
      return structuredClone(f);
    },
    async ubahStatusAnalisisJika(id, dari, ke) {
      const o = orders.find((x) => x.id === id);
      if (!o || o.status_analisis !== dari) return null;
      Object.assign(o, { status_analisis: ke, pesan_analisis: null, updated_at: waktu() });
      return structuredClone(o);
    },
    async deleteOrder(id) {
      const i = orders.findIndex((o) => o.id === id);
      if (i >= 0) orders.splice(i, 1);
      const ids = files.filter((f) => f.order_id === id).map((f) => f.id);
      for (let j = files.length - 1; j >= 0; j--) if (files[j].order_id === id) files.splice(j, 1);
      for (let j = pages.length - 1; j >= 0; j--) if (ids.includes(pages[j].file_id)) pages.splice(j, 1);
    },
    async getByCode(code) {
      const o = orders.find((x) => x.code === code);
      return o ? gabung(o, true) : null;
    },
    async listByClient(clientId, limit) {
      return orders.filter((o) => o.client_id === clientId).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map((o) => gabung(o, false));
    },
    async deletePagesForFiles(fileIds) {
      for (let i = pages.length - 1; i >= 0; i--) if (fileIds.includes(pages[i].file_id)) pages.splice(i, 1);
    },
    async listByStatusAnalisis(status, { sebelum = null, limit = 100 } = {}) {
      return orders.filter((o) => o.status_analisis === status && (!sebelum || o.updated_at < sebelum))
        .sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(0, limit).map((o) => gabung(o, false));
    },
    async getShopConfig() {
      return toko ? structuredClone(toko) : null;
    },
    async saveShopConfig(data) {
      toko = structuredClone(data);
    },
    async getHargaToko() { return structuredClone(hargaToko); },
    async saveHargaToko(d) { hargaToko = structuredClone(d); },
    async getStok() { return structuredClone(stok); },
    async saveStok(d) { stok = structuredClone(d); },
    async listSelesaiSebelum(iso) { return orders.filter((o) => o.status === "selesai" && o.selesai_at < iso).map((o) => gabung(o, false)); },
    async insertChat(rows) {
      for (const r of rows) chat.push({ id: chat.length ? chat[chat.length - 1].id + 1 : 1, intent: null, sumber: [], created_at: waktu(), ...structuredClone(r) });
      const punya = chat.filter((c) => c.client_id === rows[0].client_id);
      for (const lama of punya.slice(0, Math.max(0, punya.length - 200))) chat.splice(chat.indexOf(lama), 1);
    },
    async listChat(clientId, limit) { return structuredClone(chat.filter((c) => c.client_id === clientId).slice(-limit)); },
    async deleteChat(clientId) { for (let i = chat.length - 1; i >= 0; i--) if (chat[i].client_id === clientId) chat.splice(i, 1); },
    async listPengeluaran() { return structuredClone(keluar); },
    async insertPengeluaran(row) { const x = { id: randomUUID(), ...row }; keluar.push(x); return structuredClone(x); },
    async deletePengeluaran(id) { const i = keluar.findIndex((x) => x.id === id); if (i >= 0) keluar.splice(i, 1); },
    async getAkun(noWa) { const a = akun.find((x) => x.no_wa === noWa); return a ? structuredClone(a) : null; },
    async insertAkun(row) {
      if (akun.some((x) => x.no_wa === row.no_wa || x.client_id === row.client_id)) throw dupErr();
      akun.push({ gagal: 0, kunci_sampai: null, ...row }); return structuredClone(row);
    },
    async updateAkun(noWa, patch) { Object.assign(akun.find((x) => x.no_wa === noWa), patch); },
    async list({ status, limit, offset }) {
      const semua = orders.filter((o) => !status || o.status === status).sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { data: semua.slice(offset, offset + limit).map((o) => gabung(o, false)), total: semua.length };
    },
  };
  if (jedaMs) {
    for (const [k, f] of Object.entries(repo)) {
      if (typeof f === "function") repo[k] = async (...a) => { await new Promise((r) => setTimeout(r, jedaMs)); return f(...a); };
    }
  }
  return repo;
}
