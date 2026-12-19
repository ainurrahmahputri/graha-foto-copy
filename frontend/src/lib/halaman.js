/* Pilih halaman yang dicetak, mis. "1-3, 5". */
export function bacaHalaman(teks, total) {
  const set = new Set();
  for (const bagian of teks.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(bagian);
    if (!m) throw new Error(`"${bagian}" tidak dikenali. Contoh penulisan: 1-3, 5`);
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || a > b) throw new Error(`"${bagian}" tidak valid. Contoh penulisan: 1-3, 5`);
    if (b > total) throw new Error(`Halaman ${b} tidak ada, file ini cuma ${total} halaman`);
    for (let i = a; i <= b; i++) set.add(i);
  }
  if (!set.size) throw new Error("Tulis halamannya, contoh: 1-3, 5");
  return [...set].sort((x, y) => x - y);
}

export async function ambilHalaman(file, teks) {
  const { PDFDocument } = await import("pdf-lib");
  let asal;
  try { asal = await PDFDocument.load(await file.arrayBuffer()); }
  catch { throw new Error(`${file.name} terkunci atau rusak, jadi halamannya tidak bisa dipilih. Simpan dulu halaman yang mau dicetak sebagai PDF baru.`); }
  const hal = bacaHalaman(teks, asal.getPageCount());
  const baru = await PDFDocument.create();
  (await baru.copyPages(asal, hal.map((h) => h - 1))).forEach((p) => baru.addPage(p));
  const out = new File([await baru.save()], file.name, { type: "application/pdf" });
  return { file: out, pages: hal.length, label: teks.trim() };
}
