import { useEffect } from "react";
import { useApp } from "../../context.jsx";
import { rp } from "../../lib/format.js";
import PageTitle from "../ui/PageTitle.jsx";
import { useBar } from "../customer/PayBar.jsx";

export default function Step3() {
  const { order: o, goTab, refreshMine } = useApp();
  const calcing = o.status === "menghitung", gagal = o.status === "gagal";
  useEffect(() => {
    if (!calcing) return;
    const t = setInterval(refreshMine, 2500);
    return () => clearInterval(t);
  }, [calcing, refreshMine]);
  useBar({
    label: "Estimasi harga", amount: o.total || 0, back: true, busy: calcing, disabled: calcing,
    text: calcing ? "Menghitung harga…" : "Lacak pesanan", onNext: () => goTab(4), onBack: () => goTab(2),
  });
  return (
    <>
      <PageTitle step="Langkah 3 · Harga" a={calcing ? "Sebentar" : gagal ? "Maaf" : "Ini"} b={calcing ? "ya" : gagal ? "ya" : "harganya"} art="bag" />
      <div className="sumc">
        <small>Kode {o.code}</small>
        <div className="amt mb-1.5">{calcing ? "Menghitung…" : gagal ? "Belum bisa dihitung" : rp(o.total)}</div>
        <small>{calcing ? "AI lagi mengecek warna tiap halaman. Bisa 1–2 menit atau lebih." : gagal ? "Pesananmu tetap tercatat." : `${o.pages} halaman × ${o.copies} salinan`}</small>
      </div>
      <div className="card">
        {gagal ? <div className="res bad"><b>Analisis gagal</b>{o.pesan || "Hubungi admin."}</div>
          : calcing ? <p className="sub">Halaman ini otomatis berubah begitu harganya siap.</p>
          : <p className="sub">Ini estimasi. Sebutkan kode pesananmu di toko saat bayar dan ambil.</p>}
      </div>
    </>
  );
}
