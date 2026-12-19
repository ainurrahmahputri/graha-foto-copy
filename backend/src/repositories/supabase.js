/*
  Akses data pesanan ke Supabase (PostgREST). Semua kueri tabel ada di file ini,
  sehingga logika di src/services tidak bergantung pada Supabase.
*/
import { getSupabase } from "../config/supabase.js";

export const BATAS_RIWAYAT_CHAT = 200;
const KOLOM_BERKAS = "id, idx, nama_asli, storage_path, ukuran_bytes, jumlah_halaman, upload_selesai, saran";

export class RepoError extends Error {
  constructor(error) {
    super(`Supabase: ${error.message}`);
    this.name = "RepoError";
    this.code = error.code; // mis. 23505 = data duplikat
    this.status = 500;      // detail disembunyikan dari pengguna oleh middleware/error.js
  }
}

function cek({ data, error }) {
  if (error) throw new RepoError(error);
  return data;
}

export function buatRepoSupabase(db = getSupabase()) {
  return {
    async insertOrder(row) {
      return cek(await db.from("orders").insert(row).select().single());
    },
    async insertFiles(rows) {
      return cek(await db.from("order_files").insert(rows).select(KOLOM_BERKAS));
    },
    async insertPages(rows) {
      if (!rows.length) return;
      cek(await db.from("order_pages").insert(rows));
    },
    async updateOrder(id, patch) {
      return cek(await db.from("orders").update(patch).eq("id", id).select().single());
    },
    async updateFile(id, patch) {
      return cek(await db.from("order_files").update(patch).eq("id", id).select(KOLOM_BERKAS).single());
    },
    /** Mengubah status analisis hanya bila status saat ini = dari. Null bila sudah diubah proses lain. */
    async ubahStatusAnalisisJika(id, dari, ke) {
      return cek(await db.from("orders").update({ status_analisis: ke, pesan_analisis: null })
        .eq("id", id).eq("status_analisis", dari).select().maybeSingle());
    },
    async deleteOrder(id) {
      cek(await db.from("orders").delete().eq("id", id));
    },
    async getByCode(code) {
      return cek(await db.from("orders")
        .select(`*, order_files(${KOLOM_BERKAS}, order_pages(no_halaman, persen_warna, kelas_warna, confidence))`)
        .eq("code", code)
        .maybeSingle());
    },
    async listByClient(clientId, limit) {
      return cek(await db.from("orders")
        .select(`*, order_files(${KOLOM_BERKAS})`)
        .eq("client_id", clientId)
        .order("created_at", { ascending: false })
        .limit(limit));
    },
    async deletePagesForFiles(fileIds) {
      if (!fileIds.length) return;
      cek(await db.from("order_pages").delete().in("file_id", fileIds));
    },
    /** Pesanan dengan status analisis tertentu; bila sebelum diisi, hanya yang terakhir diubah sebelum waktu itu. */
    async listByStatusAnalisis(status, { sebelum = null, limit = 100 } = {}) {
      let q = db.from("orders").select(`*, order_files(${KOLOM_BERKAS})`).eq("status_analisis", status);
      if (sebelum) q = q.lt("updated_at", sebelum);
      return cek(await q.order("created_at", { ascending: true }).limit(limit));
    },
    async getShopConfig() {
      const row = cek(await db.from("shop_config").select("data").eq("id", 1).maybeSingle());
      return row?.data ?? null;
    },
    async saveShopConfig(data) {
      cek(await db.from("shop_config").upsert({ id: 1, data, updated_at: new Date().toISOString() }));
    },
    async getHargaToko() {
      return cek(await db.from("harga_toko").select("data").eq("id", 1).maybeSingle())?.data ?? null;
    },
    async saveHargaToko(data) {
      cek(await db.from("harga_toko").upsert({ id: 1, data, updated_at: new Date().toISOString() }));
    },
    async getStok() {
      return cek(await db.from("stok").select("data").eq("id", 1).maybeSingle())?.data ?? null;
    },
    async saveStok(data) {
      cek(await db.from("stok").upsert({ id: 1, data, updated_at: new Date().toISOString() }));
    },
    async listSelesaiSebelum(iso) {
      return cek(await db.from("orders").select(`id, order_files!inner(${KOLOM_BERKAS})`)
        .eq("status", "selesai").lt("selesai_at", iso).eq("order_files.upload_selesai", true).limit(500));
    },
    async listPengeluaran() {
      return cek(await db.from("pengeluaran").select("id, tanggal, keterangan, jumlah").order("tanggal", { ascending: false }).limit(1000));
    },
    async insertPengeluaran(row) {
      return cek(await db.from("pengeluaran").insert(row).select("id, tanggal, keterangan, jumlah").single());
    },
    async deletePengeluaran(id) {
      cek(await db.from("pengeluaran").delete().eq("id", id));
    },
    async getAkun(noWa) {
      return cek(await db.from("akun_pelanggan").select("*").eq("no_wa", noWa).maybeSingle());
    },
    async insertAkun(row) {
      return cek(await db.from("akun_pelanggan").insert(row).select().single());
    },
    async updateAkun(noWa, patch) {
      cek(await db.from("akun_pelanggan").update(patch).eq("no_wa", noWa));
    },
    // Riwayat chatbot per perangkat. Dipangkas ke BATAS_RIWAYAT_CHAT pesan terbaru agar tabel tidak membengkak.
    async insertChat(rows) {
      cek(await db.from("chat_messages").insert(rows));
      const klien = rows[0].client_id;
      const { data } = await db.from("chat_messages").select("id").eq("client_id", klien).order("id", { ascending: false }).range(BATAS_RIWAYAT_CHAT, BATAS_RIWAYAT_CHAT);
      if (data?.[0]) await db.from("chat_messages").delete().eq("client_id", klien).lte("id", data[0].id);
    },
    async listChat(clientId, limit) {
      const data = cek(await db.from("chat_messages").select("id, peran, isi, intent, sumber, created_at").eq("client_id", clientId).order("id", { ascending: false }).limit(limit));
      return data.reverse();
    },
    async deleteChat(clientId) {
      cek(await db.from("chat_messages").delete().eq("client_id", clientId));
    },
    async list({ status, limit, offset }) {
      let q = db.from("orders").select(`*, order_files(${KOLOM_BERKAS})`, { count: "exact" });
      if (status) q = q.eq("status", status);
      const { data, error, count } = await q.order("created_at", { ascending: false }).range(offset, offset + limit - 1);
      return { data: cek({ data, error }), total: count ?? data.length };
    },
  };
}
