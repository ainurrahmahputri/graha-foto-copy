/* Konfigurasi toko dan rumus harga. Rumusnya sama dengan calc() di front end:
   cetak = total_halaman * salinan * harga[warna][ukuran]
   jilid = harga.bind[jilid] * salinan */

export const SHOP0 = {
  name: "Graha Foto Copy",
  address: "Jl. Contoh No. 12, Kota Anda",
  wa: "0812-0000-0000",
  open: "08:00",
  close: "21:00",
  mode: "auto",
  prices: {
    bw: { A4: 500, F4: 600, A3: 1500 },
    color: { A4: 2000, F4: 2500, A3: 5000 },
    bind: { none: 0, staples: 1000, spiral: 7000 },
  },
  pay: {
    ewallet: [
      { n: "DANA", no: "0812-0000-0000", an: "Graha Foto Copy" },
      { n: "GoPay", no: "0812-0000-0000", an: "Graha Foto Copy" },
      { n: "OVO", no: "0812-0000-0000", an: "Graha Foto Copy" },
    ],
    bank: [
      { n: "BCA", no: "000 000 0000", an: "Graha Foto Copy" },
      { n: "BRI", no: "0000 00 000000 00 0", an: "Graha Foto Copy" },
      { n: "Mandiri", no: "000 00 0000000 0", an: "Graha Foto Copy" },
    ],
  },
};

export const COLORS = ["bw", "color"];
export const SIZES = ["A4", "F4", "A3"];
export const SIDES = ["1", "2"];
export const BINDS = ["none", "staples", "spiral"];
export const PICKUPS = ["today", "tomorrow"];

const str = (v, max, fb = "") => (typeof v === "string" ? v.trim().slice(0, max) : fb);
const price = (v, fb) => (Number.isFinite(+v) && +v >= 0 && +v <= 10_000_000 ? Math.round(+v) : fb);
const accounts = (list, fb) =>
  Array.isArray(list)
    ? list.slice(0, 20).map((a) => ({ n: str(a?.n, 40), no: str(a?.no, 40), an: str(a?.an, 80) })).filter((a) => a.n)
    : fb;

/* Gabungkan data tersimpan dengan bawaan, sekaligus membersihkan isinya. */
export function mergeShop(d) {
  if (!d || typeof d !== "object") return structuredClone(SHOP0);
  const p = d.prices || {};
  const mix = (group) =>
    Object.fromEntries(Object.entries(SHOP0.prices[group]).map(([k, fb]) => [k, price(p[group]?.[k], fb)]));
  const hhmm = (v, fb) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fb);
  return {
    name: str(d.name, 80, SHOP0.name) || SHOP0.name,
    address: str(d.address, 200, SHOP0.address),
    wa: str(d.wa, 30, SHOP0.wa),
    open: hhmm(d.open, SHOP0.open),
    close: hhmm(d.close, SHOP0.close),
    mode: ["auto", "open", "closed"].includes(d.mode) ? d.mode : "auto",
    prices: { bw: mix("bw"), color: mix("color"), bind: mix("bind") },
    pay: {
      ewallet: accounts(d.pay?.ewallet, SHOP0.pay.ewallet),
      bank: accounts(d.pay?.bank, SHOP0.pay.bank),
    },
  };
}

export function calcTotal({ files, color, size, copies, bind }, shop) {
  const pages = files.reduce((a, f) => a + (+f.pages || 0), 0);
  const unit = shop.prices[color][size];
  const print = pages * copies * unit;
  const binding = shop.prices.bind[bind] * copies;
  return { pages, unit, print, bind: binding, total: print + binding };
}
