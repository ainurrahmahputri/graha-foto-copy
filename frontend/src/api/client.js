/*
  Satu-satunya pintu data untuk front end.
  - VITE_API_URL diisi  -> semua fungsi memanggil REST API Express (lihat docs/API.md)
  - VITE_API_URL kosong -> mode demo: data di localStorage (demo.js), tidak butuh backend
*/
import { demoApi } from "./demo.js";
import { buatLiveApi } from "./live.js";

const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

/* ID perangkat pelanggan (tanpa login). Dikirim sebagai header X-Client-Id. */
/* ID perangkat: acak yang kuat (crypto), bukan Math.random */
function newId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}
/* Backend hanya menerima UUID; id lama dengan format lain dibuat ulang. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let cadangan = null;
export function clientId() {
  try {
    let id = localStorage.getItem("gfc_uid");
    if (!id || !UUID.test(id)) { id = newId(); localStorage.setItem("gfc_uid", id); }
    return id;
  } catch { return (cadangan ||= newId()); }
}

let token = null;
try { token = sessionStorage.getItem("gfc_token"); } catch { /* abaikan */ }
export const auth = {
  get on() { return !!token; },
  set(t) { token = t; try { t ? sessionStorage.setItem("gfc_token", t) : sessionStorage.removeItem("gfc_token"); } catch { /* abaikan */ } },
};

async function http(method, path, body, { raw } = {}) {
  const headers = { "X-Client-Id": clientId() };
  if (token) headers.Authorization = "Bearer " + token;
  const init = { method, headers };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(BASE + path, init); }
  catch { throw Object.assign(new Error("Server tidak bisa dihubungi. Cek koneksimu."), { status: 0 }); }
  if (raw && res.ok) return res;
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.message || (res.status >= 500 ? "Server toko sedang tidak bisa dihubungi. Coba lagi sebentar." : "Permintaan gagal (" + res.status + ")")), { status: res.status, data });
  return data;
}

export const api = BASE ? buatLiveApi(http) : demoApi;
export const isDemo = !BASE;
