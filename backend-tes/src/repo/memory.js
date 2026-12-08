/* Penyimpanan di memori. Data hilang saat server mati.
   Dipakai untuk uji coba cepat tanpa Supabase, dan untuk tes otomatis. */
import crypto from "node:crypto";

const clone = (x) => (x == null ? x : structuredClone(x));

export function createMemoryRepo() {
  let shop = null;
  const assets = { photo: null, qris: null };
  const orders = new Map(); // code -> order
  const files = new Map(); // `${code}/${idx}` -> { buffer, type }
  const proofs = new Map(); // code -> { buffer, type }
  let inventory = null;
  let expenses = [];

  const asUrl = (a) => (a ? `data:${a.type};base64,${a.buffer.toString("base64")}` : null);

  return {
    kind: "memory",

    async getShopConfig() {
      return { shop: clone(shop), photoUrl: asUrl(assets.photo), qrisUrl: asUrl(assets.qris) };
    },
    async saveShop(s) { shop = clone(s); },
    async setAsset(kind, buffer, type) { assets[kind] = { buffer, type }; },
    async clearAsset(kind) { assets[kind] = null; },

    async insertOrder(order, fileData) {
      orders.set(order.code, clone(order));
      fileData.forEach((f, i) => files.set(`${order.code}/${i}`, { buffer: f.buffer, type: f.type }));
    },
    async getOrder(code) { return clone(orders.get(code) || null); },
    async listOrders({ clientId, status } = {}) {
      return [...orders.values()]
        .filter((o) => (!clientId || o.clientId === clientId) && (!status || o.status === status))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(clone);
    },
    async updateOrder(code, patch) {
      const o = orders.get(code);
      if (!o) return null;
      Object.assign(o, clone(patch));
      return clone(o);
    },
    async getFile(code, idx) { return files.get(`${code}/${idx}`) || null; },
    async saveProof(code, buffer, type) { proofs.set(code, { buffer, type }); },
    async getProof(code) { return proofs.get(code) || null; },
    async listStuck(beforeMs) {
      return [...orders.values()].filter((o) => o.status === "menghitung" && o.createdAt < beforeMs).map(clone);
    },

    async getInventory() { return clone(inventory); },
    async saveInventory(items) { inventory = clone(items); },

    async listExpenses() { return clone([...expenses].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))); },
    async addExpense(e) {
      const x = { id: crypto.randomUUID(), d: e.d, n: e.n, amt: e.amt };
      expenses.push(x);
      return clone(x);
    },
    async deleteExpense(id) {
      const before = expenses.length;
      expenses = expenses.filter((e) => e.id !== id);
      return expenses.length < before;
    },
  };
}
