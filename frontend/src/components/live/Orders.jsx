import { useState } from "react";
import { api } from "../../api/client.js";
import { useApp } from "../../context.jsx";
import { ST, fmtDateTime, rp } from "../../lib/format.js";
import Head from "../admin/Head.jsx";

const FILTERS = [["all", "Semua"], ["menghitung", "Dihitung"], ["draft", "Belum bayar"], ["menunggu", "Bukti masuk"], ["gagal", "Gagal"], ["selesai", "Selesai"]];
const muted = { color: "var(--muted)" };

export default function Orders({ orders: semua, err, refresh, newRows }) {
  const { toast, setViewer } = useApp();
  const [filter, setFilter] = useState("all");
  const [notes, setNotes] = useState({});
  const orders = semua.filter((o) => o.status !== "belumupload");
  const list = orders.filter((o) => filter === "all" || o.status === filter);
  const run = async (fn, ok) => {
    try { await fn(); toast(ok); await refresh(); } catch (e) { toast(e.message || "Gagal"); }
  };
  return (
    <>
      <Head t="Pesanan" p="Lihat berkas pelanggan dan tandai pesanan yang sudah selesai." />
      {err && <div className="res bad mb-4"><b>Data pesanan tidak bisa dibaca</b>Coba keluar lalu login lagi ({err}).</div>}
      <div className="fl">
        {FILTERS.map(([k, l]) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      <div className="panel mt-0 pt-2 px-3.5 pb-3.5">
        {list.length ? (
          <table className="t resp"><tbody>
            <tr><th>Pesanan</th><th>Pelanggan</th><th>Detail cetak</th><th>Harga</th><th>Status</th><th>Aksi</th></tr>
            {list.map((o) => (
              <tr key={o.code} className={newRows.has(o.code) ? "newrow" : ""}>
                <td data-l="Pesanan"><span className="code">{o.code}</span><br /><small style={muted}>{fmtDateTime(o.createdAt)}</small></td>
                <td data-l="Pelanggan"><b>{o.name}</b><br /><small style={muted}>{o.wa}</small></td>
                <td data-l="Detail cetak">{o.files.length} berkas, {o.pages} hlm × {o.copies}<br />
                  <small style={muted}>{o.size}{o.laminating ? ", laminating" : ""}</small>
                  {o.note && <><br /><small>“{o.note}”</small></>}</td>
                <td data-l="Harga"><b>{o.total == null ? "—" : rp(o.total)}</b></td>
                <td data-l="Status"><span className="badge">{ST[o.status]}</span></td>
                <td data-l="Aksi">
                  <div className="acts">
                    <div className="row">
                      <button className="btn ghost sm" onClick={() => setViewer({ type: "files", order: o })}>Berkas</button>
                      <button className="btn ghost sm" disabled={!o.hasProof} onClick={() => setViewer({ type: "proof", order: o })}>Bukti</button>
                    </div>
                    <input className="inp" placeholder="Catatan admin" value={notes[o.code] ?? o.adminNote}
                      onChange={(e) => setNotes((n) => ({ ...n, [o.code]: e.target.value }))} />
                    <div className="row">
                      <button className="btn ghost sm" onClick={() => run(() => api.updateOrder(o.code, { adminNote: notes[o.code] ?? o.adminNote }), "Catatan tersimpan")}>Simpan catatan</button>
                      {o.status === "selesai"
                        ? <button className="btn ghost sm" onClick={() => run(() => api.updateOrder(o.code, { status: "belum_selesai" }), "Dibuka lagi")}>Batal selesai</button>
                        : <button className="btn primary sm" onClick={() => run(() => api.updateOrder(o.code, { status: "selesai" }), "Pesanan selesai")}>Tandai selesai</button>}
                      {o.status === "gagal" && <button className="btn ghost sm" onClick={() => run(() => api.retry(o.code), "Dianalisis ulang")}>Analisis ulang</button>}
                    </div>
                  </div>
                </td>
              </tr>
            ))}
          </tbody></table>
        ) : <div className="empty">Belum ada pesanan{filter !== "all" ? " pada filter ini" : ""}.</div>}
      </div>
    </>
  );
}
