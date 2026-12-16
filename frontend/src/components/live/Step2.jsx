import { useState } from "react";
import { useApp } from "../../context.jsx";
import { api, clientId } from "../../api/client.js";
import PageTitle from "../ui/PageTitle.jsx";
import { useBar } from "../customer/PayBar.jsx";

export default function Step2() {
  const { draft, order, setOrder, goTab, toast, refreshMine } = useApp();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const create = async () => {
    setBusy(true); setMsg("Mengunggah berkas…");
    try {
      const o = await api.createOrder(clientId(), draft, draft.files.map((f) => ({ file: f.file, pages: f.pages })));
      setOrder(o); setMsg(""); refreshMine(); toast("Pesanan dibuat"); goTab(3);
    } catch (e) { setMsg("Gagal: " + (e.message || "coba lagi")); }
    finally { setBusy(false); }
  };
  useBar({
    label: "Harga dihitung setelah upload", amount: 0, back: true, busy, disabled: busy,
    text: busy ? "Mengunggah…" : order ? "Lihat harga" : "Kirim & hitung harga",
    onNext: () => (order ? goTab(3) : create()), onBack: () => goTab(1),
  });
  return (
    <>
      <PageTitle step="Langkah 2 · Konfirmasi" a="Cek" b="pesananmu" />
      <div className="card">
        <h3>Pesananmu</h3>
        <table className="sum mt-2"><tbody>
          <tr><td>Pemesan</td><td>{draft.name}<br /><small>{draft.wa}</small></td></tr>
          <tr><td>Berkas</td><td>{draft.files.map((f) => <span key={f.id}>{f.name}<br /></span>)}</td></tr>
          <tr><td>Kertas</td><td>{draft.size}</td></tr>
          <tr><td>Salinan</td><td>{draft.copies}</td></tr>
          <tr><td>Laminating</td><td>{draft.laminating ? "Ya" : "Tidak"}</td></tr>
          {draft.note && <tr><td>Catatan</td><td>{draft.note}</td></tr>}
        </tbody></table>
        <div className="note">Harga muncul setelah AI selesai mengecek warna tiap halaman.</div>
        {msg && <div className="note">{msg}</div>}
      </div>
    </>
  );
}
