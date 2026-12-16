import { useApp } from "../../context.jsx";
import { ST, fmtDateTime, rp } from "../../lib/format.js";
import PageTitle from "../ui/PageTitle.jsx";
import { useBar } from "../customer/PayBar.jsx";

export default function Step4() {
  const { myOrders, goTab } = useApp();
  useBar({ label: "", amount: 0, text: "", hidden: true });
  return (
    <>
      <PageTitle step="Langkah 4 · Lacak" a="Pantau" b="pesanan" art="none" />
      {myOrders.length ? myOrders.map((o) => (
        <div key={o.code} data-code={o.code} className="card trk">
          <span className="code">{o.code}</span>
          <div className="sub tdate">{fmtDateTime(o.createdAt)}</div>
          <div className="tstat">{ST[o.status]}</div>
          {o.status === "gagal" && <div className="res bad"><b>Analisis gagal</b>{o.pesan || "Hubungi toko."}</div>}
          <div className="tinfo">
            <p><b>{o.name}</b></p>
            <p className="tf">{o.files.map((f, i) => <span key={i}>{f.name}<br /></span>)}</p>
            <div className="ttot">{o.total != null ? rp(o.total) : o.status === "gagal" ? "—" : "Menghitung…"}</div>
          </div>
        </div>
      )) : (
        <div className="card empty">
          <b>Belum ada pesanan</b>
          <button className="btn primary mt-3.5" onClick={() => goTab(1)}>Mulai print</button>
        </div>
      )}
    </>
  );
}
