// Batas input pesanan. Sesuaikan dengan kesepakatan tim (kapasitas Supabase, risiko R9).
export const BATAS = Object.freeze({
  maksBerkas: 20,                                   // sama dengan CHECK idx 0-19 di schema.sql
  maksUkuranBerkas: 10 * 1024 * 1024,               // 10 MB, sama dengan bucket order-files
  maksHalamanPerBerkas: Number(process.env.MAKS_HALAMAN_PER_BERKAS) || 300,
  maksRangkap: 100,
  maksNama: 100,
  maksCatatan: 500,
  maksHargaFinal: 100_000_000,
  daftarDefault: 50,
  daftarMaks: 100,
});
