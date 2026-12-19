import { useEffect, useRef, useState } from "react";
import { useApp } from "../../context.jsx";
import { dayLabel, rp } from "../../lib/format.js";
import { pdfPages, periksaPdf } from "../../lib/files.js";
import { nudge } from "../../fx/effects.js";
import PageTitle from "../ui/PageTitle.jsx";
import { useBar } from "./PayBar.jsx";
import { isDemo } from "../../api/client.js";
import { SIZES } from "../../lib/config.js";
import { bacaHalaman } from "../../lib/halaman.js";
import { batasJam } from "../../lib/jam.js";
import PdfPreview from "./PdfPreview.jsx";

/* Preset hanya mengisi pilihan awal; semuanya tetap bisa diubah pelanggan. */
const PRESET = [
  { k: "biasa", l: "Dokumen biasa", s: "Satu sisi", v: { sides: "1", bind: "none", copies: 1, modeWarna: "auto" } },
  { k: "makalah", l: "Makalah", s: "Bolak-balik, staples", v: { sides: "2", bind: "staples", copies: 1, modeWarna: "auto" } },
  { k: "praktikum", l: "Laporan praktikum", s: "Satu sisi, spiral", v: { sides: "1", bind: "spiral", copies: 1, modeWarna: "auto" } },
  { k: "skripsi", l: "Skripsi", s: "Bolak-balik, spiral, 3 salinan", v: { sides: "2", bind: "spiral", copies: 3, modeWarna: "auto" } },
  { k: "modul", l: "Modul perkuliahan", s: "Bolak-balik, spiral, hitam putih", v: { sides: "2", bind: "spiral", copies: 1, modeWarna: "bw" } },
];

let fid = 0;
const UP_ICON = (s) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 16V4m0 0l-4 4m4-4l4 4" /><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
  </svg>
);

export default function Step1() {
  const { cfg, draft, patchDraft, setDraft, setOrder, toast, goTab, calc } = useApp();
  const [over, setOver] = useState(false);
  const [leaving, setLeaving] = useState(() => new Set());
  const [bump, setBump] = useState(false);
  const [memeriksa, setMemeriksa] = useState([]);
  const [ditolak, setDitolak] = useState([]);
  const [lihat, setLihat] = useState(null);
  const dropCard = useRef(null), nameEl = useRef(null);
  const P = cfg.prices;

  const addFiles = async (list) => {
    const fresh = [], tolak = [];
    setDitolak([]);
    for (const f of list) {
      if (!isDemo && !/\.pdf$/i.test(f.name)) { toast(`${f.name} bukan PDF`); continue; }
      if (!isDemo && f.size > 10 * 1024 * 1024) { toast(`${f.name} terlalu besar (maks. 10 MB)`); continue; }
      if (isDemo && f.size > 2.5 * 1024 * 1024 && !f.type.startsWith("image/")) { toast(`${f.name} terlalu besar (maks. 2,5 MB)`); continue; }
      const isPdf = /\.pdf$/i.test(f.name);
      let halaman = 1, valid = false;
      if (isPdf && !isDemo) {
        setMemeriksa((m) => [...m, f.name]);
        try { halaman = await periksaPdf(f); valid = true; }
        catch (e) { tolak.push(e.message); continue; }
        finally { setMemeriksa((m) => { const i = m.indexOf(f.name); return i < 0 ? m : [...m.slice(0, i), ...m.slice(i + 1)]; }); }
      } else if (isPdf) halaman = await pdfPages(f);
      fresh.push({ id: ++fid, file: f, name: f.name, size: f.size, pages: halaman, auto: isPdf, valid, img: f.type.startsWith("image/"), fresh: true });
    }
    if (tolak.length) setDitolak(tolak);
    if (!fresh.length) return;
    setDraft((d) => ({ ...d, files: [...d.files, ...fresh] }));
    setOrder(null);
  };
  /* tanda "baru" cuma untuk animasi masuk */
  useEffect(() => {
    if (!draft.files.some((f) => f.fresh)) return;
    const t = setTimeout(() => setDraft((d) => ({ ...d, files: d.files.map((f) => (f.fresh ? { ...f, fresh: false } : f)) })), 600);
    return () => clearTimeout(t);
  }, [draft.files, setDraft]);

  const remove = (id) => {
    setLeaving((s) => new Set(s).add(id));
    setTimeout(() => { patchDraft({ files: draft.files.filter((f) => f.id !== id) }); setLeaving((s) => { const n = new Set(s); n.delete(id); return n; }); }, 210);
  };
  const setPages = (id, v) => patchDraft({ files: draft.files.map((f) => (f.id === id ? { ...f, pages: Math.max(1, +v || 1) } : f)) });
  const pakaiPreset = (p) => { patchDraft(p.v); setBump(true); setTimeout(() => setBump(false), 350); toast(`Preset ${p.l} dipakai. Kamu masih bisa mengubahnya.`); };
  const presetAktif = PRESET.find((p) => Object.entries(p.v).every(([k, v]) => draft[k] === v))?.k;
  const setCopies = (v) => patchDraft({ copies: Math.max(1, Math.min(500, v)) });
  const step = (d) => { setCopies(draft.copies + d); setBump(true); setTimeout(() => setBump(false), 350); };

  const rangeErr = (f) => { if (isDemo || !f.range?.trim()) return null; try { bacaHalaman(f.range, f.auto ? Math.max(f.pages, 300) : 300); return null; } catch (e) { return e.message; } };
  const rangeInfo = (f) => {
    if (!f.range?.trim()) return null;
    const e = rangeErr(f);
    return <small className="block mt-1.5" style={{ color: e ? "#b3261e" : "var(--muted)" }}>{e || `${bacaHalaman(f.range, 9999).length} halaman dipilih`}</small>;
  };
  const batas = isDemo ? null : batasJam(cfg, draft.pickup);
  const jamOk = isDemo || (!!batas && !!draft.jam && draft.jam >= batas.min && draft.jam <= batas.max);
  const jamInfo = batas && `Pilih antara ${batas.min.replace(":", ".")} dan ${batas.max.replace(":", ".")}`;
  const waOk = isDemo || /^\+?[0-9]{8,15}$/.test(draft.wa.replace(/[\s-]/g, ""));
  const ok = draft.files.length > 0 && draft.name.trim().length > 1 && waOk && jamOk && !draft.files.some(rangeErr);
  useBar({
    label: calc.pages ? `${calc.pages} hlm × ${draft.copies} salinan` : "Estimasi total",
    amount: calc.total, text: "Lanjut", disabled: !ok, onNext: () => goTab(2),
    onDisabled: () => {
      if (!draft.files.length) nudge(dropCard.current, "Pilih file yang mau dicetak dulu", false, toast);
      else if (draft.name.trim().length < 2) nudge(nameEl.current, "Isi nama pemesan dulu", true, toast);
      else if (draft.files.some(rangeErr)) toast(draft.files.map(rangeErr).find(Boolean));
      else if (!jamOk) toast(batas ? (draft.jam ? jamInfo : "Isi jam ambil dulu") : "Toko sudah mau tutup. Pilih ambil besok");
      else toast("Isi nomor WhatsApp dulu, contoh 081234567890");
    },
  });

  const opts = (k, items) => (
    <div className="opts">
      {items.map(([v, l, s]) => (
        <button key={v} className={"opt" + (draft[k] === v ? " on" : "")} onClick={() => patchDraft({ [k]: v })}>{l}{s && <small>{s}</small>}</button>
      ))}
    </div>
  );

  return (
    <>
      <PageTitle step="Langkah 1 · Berkas" a="Unggah" b="berkasmu" art="send" />
      <div className="card" ref={dropCard}>
        <h3>Berkas</h3><p className="sub">{isDemo ? "PDF, Word, atau gambar. Maksimal 2,5 MB per file." : "PDF saja. Maksimal 10 MB per file."}</p>
        <label className={"drop" + (over ? " over" : "")}
          onDragEnter={(e) => { e.preventDefault(); setOver(true); }} onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={(e) => { e.preventDefault(); setOver(false); }}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]); }}>
          <input type="file" multiple hidden accept={isDemo ? ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.txt" : ".pdf,application/pdf"}
            onChange={(e) => { addFiles([...e.target.files]); e.target.value = ""; }} />
          {UP_ICON(34)}
          <b>Pilih file</b>
        </label>
        {ditolak.length > 0 && (
          <div className="galat-berkas" role="alert">
            <ul>{ditolak.map((m) => <li key={m}>{m}</li>)}</ul>
            <button onClick={() => setDitolak([])} aria-label="Tutup pesan">&times;</button>
          </div>
        )}
        <div>
          {memeriksa.map((n, i) => (
            <div className="frow cek" key={`m${i}`}><div className="nm">{n}<small><span className="spin d" /> Memeriksa PDF…</small></div></div>
          ))}
          {draft.files.map((f) => (
            <div key={f.id}>
            <div className={"frow" + (f.fresh ? " fin" : "") + (leaving.has(f.id) ? " fout" : "")}>
              <div className="nm">{f.name}<small>{(f.size / 1024).toFixed(0)} KB{f.valid ? " · PDF valid, halaman terbaca" : f.auto ? ", halaman terdeteksi" : ", isi jumlah halaman"}</small></div>
              <input type="number" min="1" value={f.pages} onChange={(e) => setPages(f.id, e.target.value)} />
              <small>hlm</small>
              {f.auto && <button className="lihat" onClick={() => setLihat(f.id)} aria-label={`Lihat ${f.name}`}>Lihat</button>}
              <button className="x" onClick={() => remove(f.id)} aria-label={`Hapus ${f.name}`}>&times;</button>
            </div>
            {!isDemo && !leaving.has(f.id) && <div className="grp mt-2 mb-3">
              <label className="lbl">Halaman yang mau diprint</label>
              <input className="inp" placeholder="Kosongkan = semua. Contoh: 1-3, 5" value={f.range || ""}
                onChange={(e) => { setOrder(null); patchDraft({ files: draft.files.map((x) => (x.id === f.id ? { ...x, range: e.target.value } : x)) }, true); }} />
              {rangeInfo(f)}
            </div>}
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Opsi cetak</h3>
        <div className="grp preset"><label>Preset cepat</label>
          <div className="opts">
            {PRESET.map((p) => (
              <button key={p.k} className={"opt" + (presetAktif === p.k ? " on" : "")} onClick={() => pakaiPreset(p)}>{p.l}<small>{p.s}</small></button>
            ))}
          </div>
          <div className="pesan-info">Preset hanya mengisi pilihan awal. Ukuran kertas, laminating, dan lainnya tetap kamu atur sendiri.</div>
        </div>
        {isDemo && <div className="grp"><label>Warna</label>{opts("color", [["bw", "Hitam Putih"], ["color", "Berwarna"]])}</div>}
        {!isDemo && <div className="grp"><label>Warna cetak</label>
          {opts("modeWarna", [["auto", "Otomatis", "Campuran, dicek per halaman"], ["bw", "Semua hitam putih", "Lebih hemat"]])}
          <div className="pesan-info">{draft.modeWarna === "bw" ? "Semua halaman dicetak hitam putih dan dihargai tarif hitam putih." : "Halaman berwarna dan hitam putih dipisah otomatis, harga mengikuti hasil analisis tiap halaman."}</div>
        </div>}
        {!isDemo && <div className="grp"><label>Orientasi</label>{opts("orient", [["auto", "Sesuai berkas"], ["portrait", "Potret"], ["landscape", "Lanskap"]])}</div>}
        <div className="grp"><label>Ukuran kertas</label>{opts("size", SIZES.map((s) => [s, s === "F4" ? "F4 / Folio" : s]))}</div>
        <div className="grp"><label>Sisi</label>{opts("sides", [["1", "Satu sisi"], ["2", "Bolak-balik"]])}</div>
        <div className="grp"><label>Jilid</label>
          {opts("bind", [["none", "Tanpa jilid"], ["staples", "Staples", P.bind.staples > 0 && "+" + rp(P.bind.staples)], ["spiral", "Spiral", P.bind.spiral > 0 && "+" + rp(P.bind.spiral)]])}
        </div>
        <div className="grp"><label>Jumlah salinan</label>
          <div className="step">
            <button onClick={() => step(-1)}>−</button>
            <input className={bump ? "bump" : ""} type="number" min="1" max="500" value={draft.copies} onChange={(e) => setCopies(+e.target.value || 1)} />
            <button onClick={() => step(1)}>+</button>
          </div>
        </div>
        {!isDemo && <div className="grp"><label>Laminating</label>{opts("laminating", [[false, "Tidak"], [true, "Ya", cfg.laminating > 0 && "+" + rp(cfg.laminating) + " / lembar"]])}</div>}
      </div>

      <div className="card">
        <h3>Pengambilan</h3>
        <div className="opts">
          <button className={"opt" + (draft.pickup === "today" ? " on" : "")} onClick={() => patchDraft({ pickup: "today" })}>Ambil hari ini<small>{dayLabel(0)}</small></button>
          <button className={"opt" + (draft.pickup === "tomorrow" ? " on" : "")} onClick={() => patchDraft({ pickup: "tomorrow" })}>Ambil besok<small>{dayLabel(1)}</small></button>
        </div>
        {!isDemo && (batas ? (
          <div className="grp mt-3"><label htmlFor="jamAmbil">Jam</label>
            <input className="jam" id="jamAmbil" type="time" min={batas.min} max={batas.max} value={draft.jam} aria-invalid={!!draft.jam && !jamOk} onChange={(e) => patchDraft({ jam: e.target.value })} />
            <small className={"jaminfo" + (draft.jam && !jamOk ? " salah" : "")}>{jamInfo}</small>
          </div>
        ) : <div className="note">Toko sudah mau tutup. Pilih ambil besok.</div>)}
      </div>

      <div className="card">
        <h3>Data pemesan</h3>
        <div className="grp"><label className="lbl">Nama</label>
          <input className="inp" ref={nameEl} placeholder="Nama lengkap" value={draft.name} onChange={(e) => patchDraft({ name: e.target.value })} /></div>
        <div className="grp"><label className="lbl">No. WhatsApp{isDemo && " (opsional)"}</label>
          <input className="inp" inputMode="tel" placeholder="08xxxxxxxxxx" value={draft.wa} onChange={(e) => patchDraft({ wa: e.target.value }, true)} /></div>
        <div className="grp"><label className="lbl">Catatan</label>
          <input className="inp" placeholder={isDemo ? "Contoh: halaman 1-10 saja" : "Contoh: cover pakai kertas tebal"} value={draft.note} onChange={(e) => patchDraft({ note: e.target.value }, true)} /></div>
      </div>
      <PdfPreview item={draft.files.find((x) => x.id === lihat) || null} onClose={() => setLihat(null)} />
    </>
  );
}
