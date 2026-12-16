import { useState } from "react";
import { api, clientId } from "../../api/client.js";
import { useApp } from "../../context.jsx";

const baca = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

/* Simpan riwayat dengan No. WA + PIN, supaya bisa dibuka lagi dari HP atau laptop lain. */
export default function Akun() {
  const { toast } = useApp();
  const [mode, setMode] = useState(null); // null | "daftar" | "masuk"
  const [wa, setWa] = useState(""), [pin, setPin] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const akun = baca("gfc_akun");

  const kirim = async () => {
    setBusy(true); setErr("");
    try {
      clientId();
      const r = mode === "daftar" ? await api.akunDaftar(wa, pin) : await api.akunMasuk(wa, pin);
      localStorage.setItem("gfc_uid", r.clientId);
      localStorage.setItem("gfc_akun", r.noWa);
      if (mode === "masuk") location.reload();
      else { toast("Akun dibuat"); setMode(null); setPin(""); }
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const keluar = () => {
    try { localStorage.removeItem("gfc_uid"); localStorage.removeItem("gfc_akun"); } catch { /* abaikan */ }
    location.reload();
  };

  if (akun) return (
    <div className="akun"><p>Masuk sebagai <b>{akun}</b></p><button className="btn ghost sm" onClick={keluar}>Keluar</button></div>
  );
  if (!mode) return (
    <div className="akun">
      <p>Simpan riwayat pesananmu</p>
      <div className="row2">
        <button className="btn primary sm" onClick={() => setMode("daftar")}>Buat akun</button>
        <button className="btn ghost sm" onClick={() => setMode("masuk")}>Masuk</button>
      </div>
    </div>
  );
  return (
    <form className="akun" onSubmit={(e) => { e.preventDefault(); kirim(); }}>
      <p><b>{mode === "daftar" ? "Buat akun" : "Masuk"}</b></p>
      <input className="inp" inputMode="tel" placeholder="No. WhatsApp" value={wa} onChange={(e) => setWa(e.target.value)} />
      <input className="inp" type="password" inputMode="numeric" maxLength={6} placeholder="PIN 6 angka" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      {err && <p className="er" role="alert">{err}</p>}
      {mode === "masuk" && <small className="lupa">Lupa PIN? Hubungi toko.</small>}
      <div className="row2">
        <button className="btn ghost sm" type="button" onClick={() => { setMode(null); setErr(""); }}>Batal</button>
        <button className="btn primary sm" disabled={busy}>{busy ? "Tunggu…" : mode === "daftar" ? "Buat" : "Masuk"}</button>
      </div>
    </form>
  );
}
