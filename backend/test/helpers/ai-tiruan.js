/*
  Server tiruan yang meniru ai-service (ai-service/app/main.py):
    GET  /         -> { status, model, device }
    POST /predict  -> multipart field "file"; 200 { nama_file, total_halaman, rincian: [...] }, error { detail }
  Perilaku diatur per pengujian lewat srv.atur(...).
*/
import http from "node:http";

export async function mulaiAiTiruan() {
  const catatan = []; // setiap permintaan /predict: { auth, contentType, body }
  let antrianRespons = [];
  let bawaan = { status: 200, halaman: [[0, 0, 0.99]] };
  let tundaMs = 0;

  const server = http.createServer((req, res) => {
    const potongan = [];
    req.on("data", (c) => potongan.push(c));
    req.on("end", async () => {
      const kirim = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(typeof obj === "string" ? obj : JSON.stringify(obj)); };
      if (req.method === "GET" && req.url === "/") return kirim(200, { status: "ok", model: "CustomDualHeadCNN", device: "cpu" });
      if (req.method !== "POST" || req.url !== "/predict") return kirim(404, { detail: "Not Found" });
      const body = Buffer.concat(potongan);
      catatan.push({ auth: req.headers.authorization ?? null, contentType: req.headers["content-type"] ?? "", body });
      const r = antrianRespons.length ? antrianRespons.shift() : bawaan;
      const tunda = r.tundaMs ?? tundaMs;
      if (tunda) await new Promise((t) => setTimeout(t, tunda));
      if (r.mentah !== undefined) return kirim(r.status ?? 200, r.mentah);
      if (r.status !== 200) return kirim(r.status, { detail: r.detail ?? "error" });
      const halaman = r.halaman.map(([persen, kelas, confidence], i) => ({ persen_warna: persen, kelas_tarif: kelas, confidence, halaman: i + 1 }));
      kirim(200, { nama_file: "berkas.pdf", total_halaman: r.total ?? halaman.length, rincian: r.rincian ?? halaman });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;

  return {
    url,
    catatan,
    /** Respons berikutnya (berurutan); setelah habis memakai respons bawaan. */
    urutan(...respons) { antrianRespons = respons; },
    bawaan(r) { bawaan = r; antrianRespons = []; },
    tunda(ms) { tundaMs = ms; },
    reset() { catatan.length = 0; antrianRespons = []; tundaMs = 0; bawaan = { status: 200, halaman: [[0, 0, 0.99]] }; },
    tutup: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
  };
}
