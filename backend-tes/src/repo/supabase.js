/* Penyimpanan di Supabase (PostgreSQL + Storage). Skema: supabase/schema.sql.
   Hanya backend yang memakai kunci service_role. Kunci ini TIDAK boleh sampai ke front end. */
import { createClient } from "@supabase/supabase-js";

const BUCKET = { files: "order-files", proofs: "order-proofs", assets: "shop-assets" };
const STATUS_AT = /^(dikonfirmasi|dicetak|siap|selesai|ditolak)At$/;
const FILE_COLS = "idx,name,type,size,pages";

export function createSupabaseRepo({ url, key }) {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const must = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  /* baris tabel -> bentuk Order di docs/API.md (clientId ikut, dibuang di lapisan service) */
  const toOrder = (r) => ({
    code: r.code,
    clientId: r.client_id,
    name: r.name,
    wa: r.wa,
    files: (r.order_files || [])
      .slice()
      .sort((a, b) => a.idx - b.idx)
      .map((f) => ({ name: f.name, type: f.type, size: f.size, pages: f.pages })),
    color: r.color, size: r.size, sides: r.sides, copies: r.copies, bind: r.bind,
    pickup: r.pickup, pickupLabel: r.pickup_label, note: r.note,
    pages: r.pages, total: r.total, status: r.status,
    payMethod: r.pay_method || undefined,
    hasProof: r.has_proof,
    ai: r.ai || undefined,
    adminNote: r.admin_note,
    createdAt: Number(r.created_at),
    paidAt: r.paid_at == null ? undefined : Number(r.paid_at),
    ...(r.status_at || {}),
  });

  const download = async (bucket, path) => {
    const { data, error } = await db.storage.from(bucket).download(path);
    if (error || !data) return null;
    return { buffer: Buffer.from(await data.arrayBuffer()), type: data.type || "application/octet-stream" };
  };

  const ext = (type) => ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[type] || "bin");

  return {
    kind: "supabase",

    /* ---------- konfigurasi toko ---------- */
    async getShopConfig() {
      const r = must(await db.from("shop_config").select("shop,photo_path,qris_path").eq("id", 1).single());
      const pub = (p) => (p ? db.storage.from(BUCKET.assets).getPublicUrl(p).data.publicUrl : null);
      const empty = !r.shop || Object.keys(r.shop).length === 0;
      return { shop: empty ? null : r.shop, photoUrl: pub(r.photo_path), qrisUrl: pub(r.qris_path) };
    },
    async saveShop(shop) {
      must(await db.from("shop_config").update({ shop }).eq("id", 1));
    },
    async setAsset(kind, buffer, type) {
      const col = kind + "_path";
      const old = must(await db.from("shop_config").select(col).eq("id", 1).single())[col];
      const path = `${kind}-${Date.now()}.${ext(type)}`; // nama unik supaya cache CDN tidak menahan gambar lama
      must(await db.storage.from(BUCKET.assets).upload(path, buffer, { contentType: type }));
      must(await db.from("shop_config").update({ [col]: path }).eq("id", 1));
      if (old) await db.storage.from(BUCKET.assets).remove([old]);
    },
    async clearAsset(kind) {
      const col = kind + "_path";
      const old = must(await db.from("shop_config").select(col).eq("id", 1).single())[col];
      must(await db.from("shop_config").update({ [col]: null }).eq("id", 1));
      if (old) await db.storage.from(BUCKET.assets).remove([old]);
    },

    /* ---------- pesanan ---------- */
    async insertOrder(o, fileData) {
      must(await db.from("orders").insert({
        code: o.code, client_id: o.clientId, name: o.name, wa: o.wa,
        color: o.color, size: o.size, sides: o.sides, copies: o.copies, bind: o.bind,
        pickup: o.pickup, pickup_label: o.pickupLabel, note: o.note,
        pages: o.pages, total: o.total, status: o.status, created_at: o.createdAt,
      }));
      try {
        for (let i = 0; i < fileData.length; i++) {
          const path = `${o.code}/${i}`;
          must(await db.storage.from(BUCKET.files).upload(path, fileData[i].buffer, { contentType: fileData[i].type }));
          const m = o.files[i];
          must(await db.from("order_files").insert({
            order_code: o.code, idx: i, name: m.name, type: m.type, size: m.size, pages: m.pages, path,
          }));
        }
      } catch (e) {
        // gagal di tengah jalan: bersihkan supaya tidak ada pesanan setengah jadi
        await db.storage.from(BUCKET.files).remove(fileData.map((_, i) => `${o.code}/${i}`));
        await db.from("orders").delete().eq("code", o.code);
        throw e;
      }
    },
    async getOrder(code) {
      const r = must(await db.from("orders").select(`*, order_files(${FILE_COLS})`).eq("code", code).maybeSingle());
      return r ? toOrder(r) : null;
    },
    async listOrders({ clientId, status } = {}) {
      let q = db.from("orders").select(`*, order_files(${FILE_COLS})`).order("created_at", { ascending: false }).limit(500);
      if (clientId) q = q.eq("client_id", clientId);
      if (status) q = q.eq("status", status);
      return must(await q).map(toOrder);
    },
    async updateOrder(code, patch) {
      const row = {};
      const at = {};
      for (const [k, v] of Object.entries(patch)) {
        if (STATUS_AT.test(k)) at[k] = v;
        else if (k === "status") row.status = v;
        else if (k === "total") row.total = v;
        else if (k === "adminNote") row.admin_note = v;
        else if (k === "payMethod") row.pay_method = v;
        else if (k === "hasProof") row.has_proof = v;
        else if (k === "ai") row.ai = v;
        else if (k === "paidAt") row.paid_at = v;
      }
      if (Object.keys(at).length) {
        const cur = must(await db.from("orders").select("status_at").eq("code", code).maybeSingle());
        if (!cur) return null;
        row.status_at = { ...(cur.status_at || {}), ...at };
      }
      if (Object.keys(row).length) must(await db.from("orders").update(row).eq("code", code));
      return this.getOrder(code);
    },
    async getFile(code, idx) {
      const r = must(await db.from("order_files").select("path,type").eq("order_code", code).eq("idx", idx).maybeSingle());
      if (!r) return null;
      const f = await download(BUCKET.files, r.path);
      return f && { buffer: f.buffer, type: r.type };
    },
    async saveProof(code, buffer, type) {
      const path = code;
      must(await db.storage.from(BUCKET.proofs).upload(path, buffer, { contentType: type, upsert: true }));
      must(await db.from("orders").update({ proof_path: path }).eq("code", code));
    },
    async getProof(code) {
      const r = must(await db.from("orders").select("proof_path").eq("code", code).maybeSingle());
      return r?.proof_path ? download(BUCKET.proofs, r.proof_path) : null;
    },
    async listStuck(beforeMs) {
      const rows = must(await db.from("orders").select(`*, order_files(${FILE_COLS})`)
        .eq("status", "menghitung").lt("created_at", beforeMs));
      return rows.map(toOrder);
    },

    /* ---------- stok ---------- */
    async getInventory() {
      const rows = must(await db.from("inventory_items").select("n,q,min").order("pos", { ascending: true }));
      return rows.length ? rows : null;
    },
    async saveInventory(items) {
      must(await db.from("inventory_items").delete().gte("id", 0));
      if (items.length) must(await db.from("inventory_items").insert(items.map((x, pos) => ({ pos, n: x.n, q: x.q, min: x.min }))));
    },

    /* ---------- pengeluaran ---------- */
    async listExpenses() {
      return must(await db.from("expenses").select("id,d,n,amt").order("d", { ascending: false }).order("created_at", { ascending: false }));
    },
    async addExpense(e) {
      return must(await db.from("expenses").insert({ d: e.d, n: e.n, amt: e.amt }).select("id,d,n,amt").single());
    },
    async deleteExpense(id) {
      const rows = must(await db.from("expenses").delete().eq("id", id).select("id"));
      return rows.length > 0;
    },
  };
}
