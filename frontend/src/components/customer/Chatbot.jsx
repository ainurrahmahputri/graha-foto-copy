import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../../context.jsx";
import { api } from "../../api/client.js";
import Logo from "../ui/Logo.jsx";

/*
  Chatbot FAQ Graha Media. Pertanyaan dikirim ke backend (POST /api/chat), yang meneruskannya ke ai-service.
  Jawaban selalu dari API; yang tertulis di sini hanya pesan sambutan (UI) dan pesan galat.
  ai-service hanya menerima satu pertanyaan per permintaan, jadi riwayat di layar tidak berarti AI mengingat percakapan.
*/
const MAKS = 500;
const SAMBUTAN = "Halo! 👋 Selamat datang di Graha Media Percetakan. Ada yang bisa kami bantu? Kamu bisa bertanya tentang tarif cetak, layanan, atau cara melakukan pemesanan.";
/* Kalimat pintas dipilih agar terbaca benar oleh perute intent ai-service (berbasis kata kunci). */
const PINTAS = ["Berapa tarif cetak hitam putih?", "Layanan apa saja yang ada di toko?", "Bagaimana cara upload file untuk dicetak?", "Bagaimana cek status pesanan?"];
const NAMA_SUMBER = {
  "01_tarif_dan_pembulatan.md": "Tarif dan pembulatan",
  "02_layanan_dan_operasional.md": "Layanan dan operasional",
  "03_cara_pesan_dan_upload.md": "Cara pesan dan upload",
  "04_faq_dan_aturan.md": "FAQ dan aturan",
};
const namaSumber = (f) => NAMA_SUMBER[f] || String(f).replace(/^\d+_/, "").replace(/\.md$/, "").replace(/_/g, " ");
const digitWa = (v) => String(v || "").replace(/\D/g, "").replace(/^0/, "62");

const Ikon = {
  chat: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12Z" /><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" strokeWidth="2.4" /></svg>,
  kirim: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>,
  tutup: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>,
  kecil: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 12h12" /></svg>,
};

const AJAKAN = [
  "Berapa tarif cetak hitam putih?",
  "Bagaimana cara upload file untuk dicetak?",
  "Bagaimana cek status pesanan?",
];

let nomor = 0;
const buat = (peran, isi, ekstra = {}) => ({ k: ++nomor, peran, isi, ...ekstra });

export default function Chatbot() {
  const { view, tab, cfg, nav } = useApp();
  const [buka, setBuka] = useState(false);
  const [kecil, setKecil] = useState(false);
  const [pesan, setPesan] = useState([]);
  const [teks, setTeks] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [riwayatSiap, setRiwayatSiap] = useState(false);
  const [hapusYa, setHapusYa] = useState(false);
  const akhir = useRef(null), kolom = useRef(null), terakhirDikirim = useRef("");

  const tampil = view === "landing" || view === "app";

  /* Ajakan di beranda: gelembung kecil di samping tombol chat supaya pelanggan tahu fungsinya untuk bertanya. */
  const [ajakan, setAjakan] = useState(false);
  const [ajakanKe, setAjakanKe] = useState(0);
  const [ajakanTutup, setAjakanTutup] = useState(() => {
    try { return sessionStorage.getItem("gm-chat-ajakan") === "1"; } catch { return false; }
  });
  const ajakanBisa = view === "landing" && !buka && !ajakanTutup;
  useEffect(() => {
    if (!ajakanBisa) { setAjakan(false); return; }
    const muncul = setTimeout(() => setAjakan(true), 1600);
    const ganti = setInterval(() => setAjakanKe((i) => (i + 1) % AJAKAN.length), 5200);
    return () => { clearTimeout(muncul); clearInterval(ganti); };
  }, [ajakanBisa]);
  const tutupAjakan = (e) => {
    e?.stopPropagation();
    setAjakan(false); setAjakanTutup(true);
    try { sessionStorage.setItem("gm-chat-ajakan", "1"); } catch { /* abaikan */ }
  };
  const bukaDariAjakan = (tanya) => {
    setAjakan(false); setAjakanTutup(true);
    try { sessionStorage.setItem("gm-chat-ajakan", "1"); } catch { /* abaikan */ }
    if (tanya) setTeks(tanya);
    setBuka(true); setKecil(false);
  };

  /* riwayat milik perangkat ini dimuat sekali, saat jendela pertama kali dibuka */
  useEffect(() => {
    if (!buka || riwayatSiap) return;
    let batal = false;
    (async () => {
      try {
        const lama = await api.chatRiwayat();
        if (!batal && lama.length) setPesan(lama.map((m) => buat(m.peran, m.isi, { intent: m.intent, sumber: m.sumber || [] })));
      } catch { /* riwayat tidak wajib */ }
      if (!batal) setRiwayatSiap(true);
    })();
    return () => { batal = true; };
  }, [buka, riwayatSiap]);

  useEffect(() => { akhir.current?.scrollIntoView({ block: "end" }); }, [pesan, sibuk, buka, kecil]);
  useEffect(() => { if (buka && !kecil) kolom.current?.focus({ preventScroll: true }); }, [buka, kecil]);
  useEffect(() => {
    if (!buka) return;
    const esc = (e) => { if (e.key === "Escape") setBuka(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [buka]);

  const kirim = useCallback(async (isi) => {
    const bersih = isi.replace(/\s+/g, " ").trim();
    if (!bersih || sibuk) return;
    if (bersih.length > MAKS) return;
    terakhirDikirim.current = bersih;
    setPesan((m) => [...m.filter((x) => !x.galat), buat("user", bersih)]);
    setTeks(""); setSibuk(true);
    try {
      const h = await api.chatKirim(bersih);
      setPesan((m) => [...m, buat("bot", h.jawaban, { intent: h.intent, sumber: h.sumber || [] })]);
    } catch (err) {
      setPesan((m) => [...m, buat("bot", err.message || "Chatbot sedang tidak tersedia. Coba lagi sebentar.", { galat: true })]);
    } finally { setSibuk(false); }
  }, [sibuk]);

  const ulang = () => {
    const t = terakhirDikirim.current;
    if (!t) return;
    setPesan((m) => { const b = m.filter((x) => !x.galat); return b.at(-1)?.peran === "user" && b.at(-1).isi === t ? b.slice(0, -1) : b; });
    kirim(t);
  };

  const hapus = async () => {
    if (!hapusYa) { setHapusYa(true); setTimeout(() => setHapusYa(false), 4000); return; }
    setHapusYa(false);
    try { await api.chatHapus(); } catch { /* tetap kosongkan tampilan */ }
    setPesan([]);
  };

  const pergi = (path) => { setBuka(false); nav(path); };
  const wa = digitWa(cfg.wa);
  const aksi = (m) => {
    if (m.galat) return null;
    if (m.intent === "pemesanan_upload") return <button className="gmc-aksi" onClick={() => pergi("/pesan/berkas")}>Mulai pesan</button>;
    if (m.intent === "cek_status_pesanan") return <button className="gmc-aksi" onClick={() => pergi("/pesan/lacak")}>Cek pesananku</button>;
    if (m.intent === "keluhan_revisi" && wa.length >= 9) return <a className="gmc-aksi" href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">Hubungi admin di WhatsApp</a>;
    return null;
  };

  if (!tampil) return null;
  const sisa = MAKS - teks.length;

  return (
    <div className={"gmc" + (view === "app" ? " di-app" : "")}>
      {buka && <button className="gmc-latar" aria-label="Tutup chat" tabIndex={-1} onClick={() => setBuka(false)} />}
      {buka && (
        <section className={"gmc-jendela" + (kecil ? " kecil" : "")} role="dialog" aria-label="Graha Media Assistant">
          <header className="gmc-kepala" onClick={kecil ? () => setKecil(false) : undefined}>
            <span className="gmc-avatar"><Logo /><i aria-hidden="true" /></span>
            <div className="gmc-judul"><b>Graha Media Assistant</b><small>Asisten AI Graha Media</small></div>
            <button className="gmc-ikon" aria-label={kecil ? "Perbesar chat" : "Kecilkan chat"} onClick={(e) => { e.stopPropagation(); setKecil((k) => !k); }}>{Ikon.kecil}</button>
            <button className="gmc-ikon" aria-label="Tutup chat" onClick={(e) => { e.stopPropagation(); setBuka(false); }}>{Ikon.tutup}</button>
          </header>
          {!kecil && (
            <>
              <div className="gmc-isi" aria-live="polite">
                <div className="gmc-baris bot"><span className="gmc-mini"><Logo /></span><div className="gmc-gelembung">{SAMBUTAN}</div></div>
                {pesan.length === 0 && !sibuk && (
                  <div className="gmc-pintas">{PINTAS.map((q) => <button key={q} onClick={() => kirim(q)}>{q}</button>)}</div>
                )}
                {pesan.map((m) => (
                  <div key={m.k} className={"gmc-baris " + m.peran}>
                    {m.peran === "bot" && <span className="gmc-mini"><Logo /></span>}
                    <div>
                      <div className={"gmc-gelembung" + (m.galat ? " galat" : "")}>{m.isi}</div>
                      {m.galat && <button className="gmc-aksi garis" onClick={ulang} disabled={sibuk}>Coba lagi</button>}
                      {!m.galat && m.peran === "bot" && m.sumber?.length > 0 && (
                        <div className="gmc-sumber"><small>Sumber:</small>{m.sumber.map((f) => <span key={f}>{namaSumber(f)}</span>)}</div>
                      )}
                      {aksi(m)}
                    </div>
                  </div>
                ))}
                {sibuk && (
                  <div className="gmc-baris bot"><span className="gmc-mini"><Logo /></span><div className="gmc-gelembung ketik" aria-label="Asisten sedang mengetik"><i /><i /><i /></div></div>
                )}
                <div ref={akhir} />
              </div>
              <form className="gmc-input" onSubmit={(e) => { e.preventDefault(); kirim(teks); }}>
                <textarea
                  ref={kolom} rows={1} value={teks} maxLength={MAKS + 50} placeholder="Tanyakan tarif, layanan, atau cara pesan..." aria-label="Tulis pertanyaan"
                  onChange={(e) => setTeks(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); kirim(teks); } }}
                />
                <button type="submit" className="gmc-kirim" aria-label="Kirim" disabled={sibuk || !teks.trim() || sisa < 0}>{Ikon.kirim}</button>
              </form>
              <p className="gmc-catatan">
                {sisa < 60 ? <b className={sisa < 0 ? "lebih" : ""}>{sisa} karakter tersisa. </b> : null}
                AI bisa keliru. Harga final mengikuti hitungan sistem dan verifikasi admin.
                {pesan.length > 0 && <> <button type="button" className="gmc-hapus" onClick={hapus}>{hapusYa ? "Yakin hapus?" : "Hapus riwayat"}</button></>}
              </p>
            </>
          )}
        </section>
      )}
      {!buka && ajakan && (
        <div className="gmc-ajakan" role="region" aria-label="Asisten AI">
          <button className="gmc-ajakan-x" aria-label="Tutup ajakan" onClick={tutupAjakan}>×</button>
          <button className="gmc-ajakan-isi" onClick={() => bukaDariAjakan("")}>
            <b>Ada yang mau ditanyakan?</b>
            <span>Tanya Asisten AI soal tarif, layanan, atau cara memesan.</span>
          </button>
          <button key={ajakanKe} className="gmc-ajakan-tanya" onClick={() => bukaDariAjakan(AJAKAN[ajakanKe])}>
            “{AJAKAN[ajakanKe]}”
          </button>
        </div>
      )}
      {!buka && (
        <button className={`gmc-fab${ajakan ? " sapa" : ""}`} aria-label="Buka chat Graha Media Assistant" onClick={() => { setBuka(true); setKecil(false); }}>{Ikon.chat}</button>
      )}
    </div>
  );
}
