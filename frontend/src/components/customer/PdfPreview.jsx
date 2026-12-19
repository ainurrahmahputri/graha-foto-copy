import { useEffect, useState } from "react";
import Modal from "../ui/Modal.jsx";

/* Pratinjau PDF memakai penampil bawaan browser (navigasi halaman dan zoom sudah ada di dalamnya). */
export default function PdfPreview({ item, onClose }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const file = item?.file;
    if (!file) { setUrl(null); return; }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [item?.file]);
  return (
    <Modal id="pdfM" on={!!item} wide onClose={onClose}>
      {item && (
        <>
          <h3 className="pdf-judul">{item.name}</h3>
          <p className="pdf-info">
            {item.pages} halaman · {(item.size / 1024).toFixed(0)} KB
            {item.range?.trim() && <> · akan dicetak: halaman {item.range.trim()}</>}
          </p>
          {url && <iframe title={`Pratinjau ${item.name}`} src={url} className="pdf-frame" />}
          <p className="pdf-info">
            Periksa isi berkas sebelum memesan. Bila pratinjau tidak tampil di perangkatmu,{" "}
            {url && <a href={url} target="_blank" rel="noopener noreferrer">buka di tab baru</a>}.
          </p>
        </>
      )}
    </Modal>
  );
}
