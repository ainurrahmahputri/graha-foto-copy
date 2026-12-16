import { useRef, useState } from "react";
import { useApp } from "../../context.jsx";
import { pdfPages } from "../../lib/files.js";
import { nudge } from "../../fx/effects.js";
import PageTitle from "../ui/PageTitle.jsx";
import { useBar } from "../customer/PayBar.jsx";

let fid = 0;
export default function Step1() {
  const { draft, patchDraft, setDraft, setOrder, toast, goTab } = useApp();
  const [over, setOver] = useState(false);
  const dropCard = useRef(null), nameEl = useRef(null), waEl = useRef(null);

  const addFiles = async (list) => {
    const fresh = [];
    for (const f of list) {
      if (!/\.pdf$/i.test(f.name)) { toast(`${f.name} bukan PDF`); continue; }
      if (f.size > 10 * 1024 * 1024) { toast(`${f.name} terlalu besar (maks. 10 MB)`); continue; }
      fresh.push({ id: ++fid, file: f, name: f.name, size: f.size, pages: await pdfPages(f) });
    }
    if (!fresh.length) return;
    setDraft((d) => ({ ...d, files: [...d.files, ...fresh] }));
    setOrder(null);
  };
  const waOk = /^\+?[0-9]{8,15}$/.test(draft.wa.replace(/[\s-]/g, ""));
  const ok = draft.files.length > 0 && draft.name.trim().length > 1 && waOk;
  useBar({
    label: "Harga dihitung setelah upload", amount: 0, text: "Lanjut", disabled: !ok, onNext: () => goTab(2),
    onDisabled: () => {
      if (!draft.files.length) nudge(dropCard.current, "Pilih file PDF dulu", false, toast);
      else if (draft.name.trim().length < 2) nudge(nameEl.current, "Isi nama pemesan dulu", true, toast);
      else nudge(waEl.current, "Isi nomor WhatsApp yang benar", true, toast);
    },
  });
  const opt = (on, patch, label) => (
    <button key={label} className={"opt" + (on ? " on" : "")} onClick={() => patchDraft(patch)}>{label}</button>
  );
  return (
    <>
      <PageTitle step="Langkah 1 · Berkas" a="Unggah" b="berkasmu" art="send" />
      <div className="card" ref={dropCard}>
        <h3>Berkas</h3><p className="sub">PDF saja. Maksimal 10 MB per file.</p>
        <label className={"drop" + (over ? " over" : "")}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]); }}>
          <input type="file" multiple hidden accept=".pdf,application/pdf" onChange={(e) => { addFiles([...e.target.files]); e.target.value = ""; }} />
          <b>Pilih file atau seret ke sini</b>
        </label>
        {draft.files.map((f) => (
          <div key={f.id} className="frow">
            <div className="nm">{f.name}<small>{(f.size / 1024).toFixed(0)} KB</small></div>
            <button className="x" onClick={() => patchDraft({ files: draft.files.filter((x) => x.id !== f.id) })}>&times;</button>
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Opsi cetak</h3>
        <div className="grp"><label>Jenis kertas</label>
          <div className="opts">{["A4", "Legal", "Kertas Sertif"].map((s) => opt(draft.size === s, { size: s }, s))}</div></div>
        <div className="grp"><label>Laminating</label>
          <div className="opts">{opt(!draft.laminating, { laminating: false }, "Tidak")}{opt(!!draft.laminating, { laminating: true }, "Ya")}</div></div>
        <div className="grp"><label>Jumlah salinan</label>
          <div className="step">
            <button onClick={() => patchDraft({ copies: Math.max(1, draft.copies - 1) })}>−</button>
            <input type="number" min="1" max="100" value={draft.copies} onChange={(e) => patchDraft({ copies: Math.max(1, Math.min(100, Math.floor(+e.target.value) || 1)) })} />
            <button onClick={() => patchDraft({ copies: Math.min(100, draft.copies + 1) })}>+</button>
          </div></div>
      </div>
      <div className="card">
        <h3>Data pemesan</h3>
        <div className="grp"><label className="lbl">Nama</label>
          <input className="inp" ref={nameEl} placeholder="Nama lengkap" value={draft.name} onChange={(e) => patchDraft({ name: e.target.value })} /></div>
        <div className="grp"><label className="lbl">No. WhatsApp</label>
          <input className="inp" ref={waEl} inputMode="tel" placeholder="08xxxxxxxxxx" value={draft.wa} onChange={(e) => patchDraft({ wa: e.target.value })} /></div>
        <div className="grp"><label className="lbl">Catatan (opsional)</label>
          <input className="inp" maxLength={500} placeholder="Contoh: jilid di kiri" value={draft.note} onChange={(e) => patchDraft({ note: e.target.value })} /></div>
      </div>
    </>
  );
}
