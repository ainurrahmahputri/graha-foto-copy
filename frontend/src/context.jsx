import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { api, auth, clientId, isDemo } from "./api/client.js";
import { mergeCfg } from "./lib/config.js";
import { ST, calc as calcTotal } from "./lib/format.js";
import { burst, hap } from "./fx/effects.js";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const DRAFT0 = { files: [], color: "bw", size: "A4", sides: "1", copies: 1, bind: "none", pickup: "today", name: "", wa: "", note: "", laminating: false, jam: "", modeWarna: "auto", orient: "auto" };
const NOTIFY = ["dikonfirmasi", "dicetak", "siap", "selesai", "ditolak", "diproses", "gagal"];

/* Alamat halaman: /  (beranda), /pesan/berkas|konfirmasi|bayar|lacak, /admin/pesanan|keuangan|stok|harga|pengaturan */
export const LANGKAH = { 1: "berkas", 2: "konfirmasi", 3: "bayar", 4: "lacak" };
export const MENU_ADMIN = { orders: "pesanan", money: "keuangan", items: "stok", price: "harga", set: "pengaturan" };
function bacaJalur(pathname) {
  const p = pathname.replace(/\/+$/, "") || "/";
  const [, a, b] = p.split("/");
  if (a === "admin") return { view: "admin", menu: Object.keys(MENU_ADMIN).find((k) => MENU_ADMIN[k] === b) || null };
  if (a === "pesan") return { view: "app", tab: Number(Object.keys(LANGKAH).find((k) => LANGKAH[k] === b)) || 0 };
  return { view: "landing" };
}

export function AppProvider({ children }) {
  const nav = useNavigate();
  const loc = useLocation();
  const jalur = bacaJalur(loc.pathname);
  /* --- toko & tampilan --- */
  const [cfg, setCfg] = useState(() => mergeCfg(null));
  const [photo, setPhoto] = useState(null);
  const [qris, setQris] = useState(null);
  const [booted, setBooted] = useState(false);
  const [masuk, setMasuk] = useState(() => auth.on);
  const view = !booted ? "splash" : jalur.view === "admin" && !masuk ? "landing" : jalur.view;
  const [avPick, setAvPick] = useState(null);

  /* --- alur pelanggan --- */
  const [draft, setDraft] = useState(DRAFT0);
  const [order, setOrder] = useState(null);
  const [proof, setProof] = useState(null);
  const [payMethod, setPayMethod] = useState("qris");
  const [myOrders, setMyOrders] = useState([]);
  const [flash, setFlash] = useState(() => new Set());

  /* --- toast --- */
  const [toastMsg, setToastMsg] = useState({ text: "", on: false });
  const tt = useRef();
  const toast = useCallback((text) => {
    setToastMsg({ text, on: true });
    clearTimeout(tt.current);
    tt.current = setTimeout(() => setToastMsg((m) => ({ ...m, on: false })), 2800);
  }, []);

  /* --- navigasi --- */
  const go = useCallback((v) => {
    nav(v === "admin" ? "/admin/pesanan" : v === "app" ? "/pesan/berkas" : "/");
  }, [nav]);
  const tab = jalur.tab || 1;
  const goTab = useCallback((k) => { nav("/pesan/" + LANGKAH[k]); }, [nav]);
  useEffect(() => {
    document.body.dataset.mode = view === "admin" ? "admin" : "cust";
    requestAnimationFrame(() => { const el = document.getElementById(view); if (el) el.scrollTop = 0; window.scrollTo(0, 0); });
  }, [view]);
  useEffect(() => {
    const judul = { admin: "Dashboard admin", app: "Pesan print", landing: "" }[view];
    document.title = judul ? judul + " · Graha Media Percetakan" : "Graha Media Percetakan";
  }, [view]);

  /* --- konfigurasi toko (polling ringan) --- */
  const loadConfig = useCallback(async () => {
    try {
      const d = await api.getConfig();
      setCfg(mergeCfg(d.shop)); setPhoto(d.photoUrl || null); setQris(d.qrisUrl || null);
    } catch { /* pakai bawaan */ }
  }, []);
  useEffect(() => { loadConfig(); const t = setInterval(loadConfig, 60000); return () => clearInterval(t); }, [loadConfig]);

  /* --- splash --- */
  useEffect(() => {
    const t = setTimeout(() => setBooted(true), 1350);
    return () => clearTimeout(t);
  }, []);

  /* --- pesanan milik perangkat ini: dipantau saat layar pelanggan terbuka --- */
  const lastSt = useRef({});
  const mineRef = useRef([]);
  mineRef.current = myOrders;
  const refreshMine = useCallback(async () => {
    try {
      const rows = await api.myOrders(clientId());
      rows.forEach((o) => {
        const p = lastSt.current[o.code];
        if (p !== undefined && p !== o.status && NOTIFY.includes(o.status)) {
          setFlash((s) => new Set(s).add(o.code));
          toast("Status pesananmu: " + ST[o.status]); hap([10, 30, 10]);
          if (o.status === "siap") setTimeout(() => { const c = document.querySelector(`[data-code="${o.code}"] .code`); if (c) burst(c); }, 300);
        }
        if (p === "menghitung" && o.status === "draft") { toast("Harga pesananmu sudah siap"); hap([10, 30, 10]); }
        lastSt.current[o.code] = o.status;
      });
      setMyOrders(rows);
      setOrder((cur) => (cur ? rows.find((x) => x.code === cur.code) || cur : cur));
    } catch { /* abaikan, coba lagi di polling berikutnya */ }
  }, [toast]);
  useEffect(() => {
    if (view !== "app") return;
    refreshMine();
    const t = setInterval(refreshMine, 5000);
    return () => clearInterval(t);
  }, [view, refreshMine]);

  /* --- draft --- */
  const patchDraft = useCallback((patch, keepOrder) => {
    setDraft((d) => ({ ...d, ...patch }));
    if (!keepOrder) setOrder(null);
  }, []);
  const calc = useMemo(() => (isDemo ? calcTotal(draft, cfg) : { pages: 0, unit: 0, print: 0, bind: 0, total: 0 }), [draft, cfg]);

  /* --- admin --- */
  const [loginOpen, setLoginOpen] = useState(false);
  const [viewer, setViewer] = useState(null); // { title, body } untuk modal berkas/bukti
  const enterAdmin = useCallback(() => { setMasuk(true); nav("/admin/" + (MENU_ADMIN[jalur.menu] || "pesanan"), { replace: true }); }, [nav, jalur.menu]);
  const exitAdmin = useCallback(() => { auth.set(null); setMasuk(false); nav("/"); }, [nav]);
  const demoAdmin = useCallback(() => { auth.set("demo-admin"); setMasuk(true); nav("/admin/pesanan"); }, [nav]);

  /* alamat yang tidak masuk akal dirapikan */
  useEffect(() => {
    if (!booted) return;
    if (jalur.view === "admin") {
      if (!masuk) setLoginOpen(true);                                   // buka /admin tanpa login: minta login
      else if (!jalur.menu) nav("/admin/pesanan", { replace: true });
    } else if (jalur.view === "app") {
      if (!jalur.tab || (jalur.tab === 2 && !draft.files.length) || (jalur.tab === 3 && !order)) nav("/pesan/berkas", { replace: true });
    } else if (loc.pathname !== "/") nav("/", { replace: true });
  }, [booted, jalur.view, jalur.menu, jalur.tab, masuk, draft.files.length, order, loc.pathname, nav]);

  const value = {
    cfg, photo, qris, view, go, loadConfig, avPick, setAvPick, isDemo,
    tab, goTab, draft, patchDraft, setDraft, order, setOrder, proof, setProof, payMethod, setPayMethod,
    myOrders, refreshMine, flash, setFlash, calc,
    toast, toastMsg,
    jalur, nav, loginOpen, setLoginOpen, viewer, setViewer, enterAdmin, exitAdmin, demoAdmin,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
