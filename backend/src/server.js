import "dotenv/config";

const PORT = Number(process.env.PORT) || 3000;

// app.js dimuat secara dinamis supaya kesalahan konfigurasi (mis. tarif.json rusak)
// tampil sebagai pesan yang jelas, bukan stack trace panjang.
try {
  const { default: app } = await import("./app.js");
  app.listen(PORT, () => {
    console.log(`Backend Graha Media jalan di http://localhost:${PORT}/api`);
  });
} catch (err) {
  if (err.name === "KonfigurasiError") {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
