import { useEffect, useState } from "react";
import { api } from "../../api/client.js";
import { useApp } from "../../context.jsx";
import Head from "./Head.jsx";

export default function PricesTab() {
  const { toast, loadConfig } = useApp();
  const [h, setH] = useState(null), [err, setErr] = useState(""), [saving, setSaving] = useState(false);
  useEffect(() => { api.getHarga().then(setH).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="res bad"><b>Harga tidak bisa dimuat</b>{err}</div>;
  if (!h) return <div className="empty"><span className="spin d" /></div>;

  const set = (path, v) => setH((s) => {
    const n = structuredClone(s); let t = n;
    path.slice(0, -1).forEach((k) => (t = t[k]));
    t[path.at(-1)] = v === "" ? "" : Math.max(0, Math.round(+v));
    return n;
  });
  const inp = (path, label) => (
    <input className="inp" type="number" min="0" aria-label={label} value={path.reduce((a, k) => a[k], h)} onChange={(e) => set(path, e.target.value)} />
  );
  const save = async () => {
    setSaving(true);
    try { setH(await api.saveHarga(h)); await loadConfig(); toast("Harga tersimpan"); } catch (e) { toast(e.message); }
    setSaving(false);
  };
  return (
    <>
      <Head t="Harga" />
      <div className="panel mt-0"><h3>Cetak</h3>
        <div className="tscroll"><table className="t harga"><tbody>
          <tr><th>Kertas</th><th>Hitam putih (Rp)</th><th>Dapat (lembar)</th>{h.kelas_warna.map((c) => <th key={c}>Warna {c}%</th>)}</tr>
          {Object.keys(h.tarif).map((n) => (
            <tr key={n}><td><b>{n}</b></td>
              <td>{inp(["tarif", n, "bw_harga"], n + " hitam putih")}</td>
              <td>{inp(["tarif", n, "bw_per_lembar"], n + " lembar")}</td>
              {h.kelas_warna.map((c) => <td key={c}>{inp(["tarif", n, "warna", String(c)], `${n} warna ${c}%`)}</td>)}
            </tr>
          ))}
        </tbody></table></div>
      </div>
      <div className="panel"><h3>Tambahan</h3>
        <div className="two">
          <div><label className="lbl">Jilid staples / salinan</label>{inp(["jilid", "staples"], "Jilid staples")}</div>
          <div><label className="lbl">Jilid spiral / salinan</label>{inp(["jilid", "spiral"], "Jilid spiral")}</div>
          <div><label className="lbl">Laminating / lembar</label>{inp(["laminating_per_lembar"], "Laminating")}</div>
        </div>
      </div>
      <button className="btn primary mt-4.5" disabled={saving} onClick={save}>{saving ? "Menyimpan…" : "Simpan harga"}</button>
    </>
  );
}
