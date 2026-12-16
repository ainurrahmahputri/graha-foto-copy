import "dotenv/config";

const PORT = Number(process.env.PORT) || 3000;

// app.js dimuat secara dinamis supaya kesalahan konfigurasi (mis. tarif.json rusak)
// tampil sebagai pesan yang jelas, bukan stack trace panjang.
try {
  const { default: app } = await import("./app.js");
  const { konfigurasiAnalisis } = await import("./config/analisis.js");
  const cfg = konfigurasiAnalisis();
  if (cfg.masalah.length) {
    console.error(`Konfigurasi analisis tidak valid:\n- ${cfg.masalah.join("\n- ")}`);
    process.exit(1);
  }
  app.listen(PORT, () => {
    console.log(`Backend Graha Media jalan di http://localhost:${PORT}/api`);
    console.log(cfg.mode === "ai" ? `Analisis warna: layanan model di ${cfg.url}` : "Analisis warna: TIRUAN (isi AI_URL untuk memakai model sungguhan)");
  });
  // Pulihkan analisis yang terputus saat server mati, lalu sapu berkala (butuh Supabase).
  const { supabaseTerkonfigurasi } = await import("./config/supabase.js");
  if (supabaseTerkonfigurasi()) {
    const { pulihkanAnalisis, mulaiPenyapu } = await import("./services/analisisLatar.js");
    pulihkanAnalisis()
      .then((n) => n && console.log(`[analisis] ${n} pesanan yang terputus dijadwalkan ulang`))
      .catch((err) => console.error("[analisis] pemulihan gagal:", err.message));
    mulaiPenyapu();
  }
} catch (err) {
  if (err.name === "KonfigurasiError") {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
