import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../../context.jsx";
import { api, isDemo } from "../../api/client.js";
import { fakeQR, shrinkImage } from "../../lib/files.js";
import { rp, sleep } from "../../lib/format.js";
import { burst, hap, nudge } from "../../fx/effects.js";
import PageTitle from "../ui/PageTitle.jsx";
import { useBar } from "./PayBar.jsx";

const CK = (
  <svg className="ck" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" /><path d="M7 12.5l3.3 3.3L17 9" /></svg>
);

const NAMA = { cetakBw: "Cetak hitam putih", cetakWarna: "Cetak berwarna", laminating: "Laminating", jilid: "Jilid" };
function baris(o) {
  const r = Object.entries(o.rincian).filter(([k, v]) => NAMA[k] && v > 0).map(([k, v]) => [NAMA[k], v]);
  const selisih = o.total - r.reduce((a, [, v]) => a + v, 0);
  if (Math.abs(selisih) >= 1) r.push([o.hargaFinal != null ? "Penyesuaian toko" : "Pembulatan", selisih]);
  return r;
}

/* Ringkasan jumlah halaman dari hasil backend (perBerkas), untuk keterangan di rincian harga. */
function hitungHalaman(o) {
  if (!o.perBerkas?.length) return null;
  const bw = o.perBerkas.reduce((a, b) => a + b.bw, 0);
  const warna = o.perBerkas.reduce((a, b) => a + Object.values(b.warna || {}).reduce((x, y) => x + y, 0), 0);
  return { bw, warna, total: bw + warna };
}

export default function Step3() {
  const { cfg, qris, order, setOrder, proof, setProof, payMethod, setPayMethod, goTab, toast, refreshMine } = useApp();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(null);
  const [scan, setScan] = useState(null);
  const [zoom, setZoom] = useState(false);
  const dropCard = useRef(null), img = useRef(null), resBox = useRef(null);
  const o = order;
  const calcing = o.status === "menghitung";
  const paid = o.status !== "draft" && !calcing && !result && !checking; // dianggap "sudah" hanya kalau bukan baru dikirim sekarang
  const preview = useMemo(() => (proof ? URL.createObjectURL(proof) : null), [proof]);

  /* selama harga dihitung, cek lebih sering supaya halaman cepat lanjut */
  useEffect(() => {
    if (!calcing) return;
    const t = setInterval(refreshMine, 2000);
    return () => clearInterval(t);
  }, [calcing, refreshMine]);

  /* konfeti + getar sekali saat bukti diterima */
  useEffect(() => { if (result && !result.bad && resBox.current) { burst(resBox.current); hap([14, 40, 20]); } }, [result]);

  const copy = async (no) => {
    try { await navigator.clipboard.writeText(no.replace(/\D/g, "")); toast("Nomor disalin"); }
    catch { toast("Salin manual: " + no); }
    setCopied(no); setTimeout(() => setCopied(null), 1500);
  };

  const pickProof = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { setProof(await shrinkImage(f, 1100, 0.78)); setResult(null); }
    catch { toast("Gambar tidak bisa dibaca"); }
  };

  const submit = async () => {
    const im = img.current;
    if (im) setScan({ left: im.offsetLeft, top: im.offsetTop, width: im.offsetWidth, height: im.offsetHeight });
    setChecking(true); setResult(null);
    try {
      /* Server menjalankan cek AI (nominal, status, tanda edit). Hasilnya ada di order.ai. */
      const upd = await api.sendProof(o.code, proof, payMethod);
      setOrder(upd); refreshMine();
      setResult({ manual: !!upd.ai?.manual, note: upd.ai?.note });
      toast("Bukti terkirim");
      await sleep(1000); goTab(4);
    } catch (e) {
      const reasons = e.status === 422 && e.data?.reasons?.length ? e.data.reasons : null;
      setResult({ bad: true, reasons, message: e.message });
    } finally { setChecking(false); setScan(null); }
  };

  useBar({
    label: calcing ? "Harga" : "Total", amount: o.total || 0, back: true, busy: checking || calcing,
    text: calcing ? "Menghitung harga…" : paid || o.status === "gagal" ? "Lacak pesanan" : checking ? "Memeriksa…" : "Periksa bukti bayar",
    disabled: calcing || (!paid && o.status !== "gagal" && (!proof || checking || (result && !result.bad))),
    onNext: () => (paid || o.status === "gagal" ? goTab(4) : submit()),
    onBack: () => goTab(2),
    onDisabled: () => !proof && nudge(dropCard.current, "Upload bukti bayar dulu", false, toast),
  });

  const accounts = payMethod === "qris" ? null : cfg.pay[payMethod];
  if (calcing) return (
    <>
      <PageTitle step="Langkah 3 · Bayar" a="Sebentar" b="ya" art="bag" />
      <div className="sumc">
        <small>Kode <span className="code" style={{ background: "rgba(255,255,255,.12)", color: "#fff" }}>{o.code}</span></small>
        <div className="amt mb-1.5">Menghitung…</div>
        
      </div>
      <div className="card">
        <h3>Harga lagi dihitung</h3>
        <p className="sub">Sekitar 1–2 menit.</p>
      </div>
    </>
  );
  if (o.status === "gagal") return (
    <>
      <PageTitle step="Langkah 3 · Bayar" a="Maaf" b="ya" art="bag" />
      <div className="card"><div className="res bad"><b>Harga belum bisa dihitung</b>{o.pesan || "Hubungi admin."}</div></div>
    </>
  );
  return (
    <>
      <PageTitle step="Langkah 3 · Bayar" a="Saatnya" b="bayar" art="bag" />
      <div className="sumc">
        <small>Total bayar, kode <span className="code" style={{ background: "rgba(255,255,255,.12)", color: "#fff" }}
          onClick={() => { navigator.clipboard?.writeText(o.code).then(() => toast("Kode pesanan disalin")).catch(() => toast("Kode: " + o.code)); }}>{o.code}</span></small>
        <div className="amt mb-1.5">{rp(o.total)}</div>
        
      </div>

      {o.rincian && (
        <details className="rinci">
          <summary>Rincian harga</summary>
          {(() => {
            const h = hitungHalaman(o);
            const ket = { "Cetak hitam putih": h && `${h.bw} halaman × ${o.copies} salinan`, "Cetak berwarna": h && `${h.warna} halaman × ${o.copies} salinan`, Laminating: h && `${h.total * o.copies} lembar`, Jilid: `${o.copies} salinan` };
            return baris(o).map(([l, v]) => <div key={l}><span>{l}{ket[l] && <small className="sub">{ket[l]}</small>}</span><b>{rp(v)}</b></div>);
          })()}
          <div className="total"><span>Total seluruh pesanan</span><b>{rp(o.total)}</b></div>
          {o.perBerkas?.length > 0 && (
            <>
              <span className="judul">Per dokumen (cetak{o.laminating ? " + laminating" : ""}, sebelum pembulatan)</span>
              {o.perBerkas.map((b) => <div key={b.idx}><span>{b.nama}<small className="sub">{b.halaman} halaman × {o.copies} salinan</small></span><b>{rp(b.harga)}</b></div>)}
            </>
          )}
          <span className="catatan">Tarif dihitung per lembar hasil cetak (kertas sudah termasuk). Harga final dikonfirmasi sistem dan admin toko.</span>
        </details>
      )}
      {o.saran?.length > 0 && (
        <div className="saran">
          <b>Saran untuk berkasmu</b>
          {o.saran.map((s, i) => <p key={i}>{o.saran.length > 1 && <em>{s.nama}: </em>}{s.teks}</p>)}
        </div>
      )}

      <div className="card">
        <h3>Metode pembayaran</h3>
        <div className="opts mt-3">
          {[["qris", "QRIS"], ["ewallet", "E-Wallet"], ["bank", "Transfer Bank"]].map(([k, l]) => (
            <button key={k} className={"opt" + (payMethod === k ? " on" : "")} onClick={() => setPayMethod(k)}>{l}</button>
          ))}
        </div>
        {accounts ? (!accounts.length ? <p className="sub mt-3 mb-0">Toko belum mengisi nomor untuk metode ini. Pilih metode lain atau hubungi admin.</p> : accounts.map((a, i) => (
          <div className="acc" key={i}>
            <span className="n">{a.n}</span>
            <span className="no">{a.no}<small>a.n. {a.an}</small></span>
            <button className={"btn ghost sm" + (copied === a.no ? " copied" : "")} onClick={() => copy(a.no)}>{copied === a.no ? "Tersalin ✓" : "Salin"}</button>
          </div>
        ))) : !qris && !isDemo ? <p className="sub mt-3 mb-0">Toko belum menambahkan QRIS. Pilih metode lain atau hubungi admin.</p> : (
          <>
            <div className="qrcard">
              <div className="qrhead"><b>QRIS</b><span>{cfg.name}</span></div>
              <button type="button" className="qrimg" onClick={() => setZoom(true)} aria-label="Perbesar QRIS">
                {qris ? <img src={qris} alt="QRIS" /> : <span dangerouslySetInnerHTML={{ __html: fakeQR() }} />}
              </button>
              <div className="qramt">{rp(o.total)}</div>
              <small>Ketuk untuk memperbesar</small>
            </div>
            {zoom && createPortal(
              <div className="qrzoom" onClick={() => setZoom(false)}>
                <div>{qris ? <img src={qris} alt="QRIS" /> : <span dangerouslySetInnerHTML={{ __html: fakeQR() }} />}</div>
                <p>Ketuk untuk menutup</p>
              </div>, document.body)}
            {!qris && <p className="sub mt-2 mb-0">Admin belum menambahkan QRIS. Gambar di atas hanya contoh.</p>}
          </>
        )}
      </div>

      <div className="card" ref={dropCard}>
        <h3>Upload bukti bayar</h3>
        {paid ? (
          <div className="res ok"><b>Bukti sudah diterima</b>Pesananmu masuk antrean konfirmasi admin.</div>
        ) : (
          <>
            <label className="drop">
              <input type="file" accept="image/*" hidden onChange={pickProof} />
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4m0 0l-4 4m4-4l4 4" /><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" /></svg>
              <b>Pilih foto atau screenshot struk</b>
            </label>
            <div className="proofbox relative">
              {preview && <img ref={img} src={preview} alt="Bukti bayar" />}
              {scan && <i className="scanln" style={scan} />}
            </div>
            <div>
              {result && result.bad && (
                <div className="res bad">
                  <b>{result.reasons ? "Bukti belum sesuai" : "Gagal mengirim"}</b>
                  {result.reasons ? <>{result.reasons.map((r, i) => <span key={i}>{r}<br /></span>)}Pastikan nominalnya tepat {rp(o.total)}, lalu upload ulang bukti yang jelas.</> : result.message}
                </div>
              )}
              {result && !result.bad && (
                <div className={"res " + (result.manual ? "warn" : "ok")} ref={resBox}>
                  {CK}<b>{result.manual ? "Bukti diterima" : "Bukti sesuai"}</b>
                  {result.manual ? result.note : "Nominalnya cocok. Pesananmu masuk antrean konfirmasi admin."}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
