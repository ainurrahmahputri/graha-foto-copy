/** Storage tiruan: menyimpan objek di memori. unggah() meniru frontend yang mengunggah lewat signed URL. */
export function buatStorageMemori({ gagalBuatUrl = false } = {}) {
  const objek = new Map(); // path -> { ukuran, mimetype }
  const urlDibuat = [];
  return {
    objek,
    urlDibuat,
    unggah(path, ukuran = 1000, mimetype = "application/pdf", isi = undefined) {
      objek.set(path, { ukuran, mimetype, isi });
    },
    async buatUrlUpload(path) {
      if (gagalBuatUrl) throw Object.assign(new Error("Storage: gagal"), { status: 500 });
      urlDibuat.push(path);
      return { signedUrl: `https://contoh.supabase.co/storage/v1/object/upload/sign/order-files/${path}?token=t`, token: "t-" + path, path };
    },
    async daftarObjek(folder) {
      return [...objek].filter(([p]) => p.startsWith(folder + "/"))
        .map(([p, v]) => ({ nama: p.slice(folder.length + 1), ukuran: v.ukuran, mimetype: v.mimetype }));
    },
    async unduh(path) {
      if (!objek.has(path)) throw new Error("Storage: Object not found");
      return objek.get(path).isi ?? Buffer.from("%PDF-1.4 uji");
    },
    async hapus(paths) {
      for (const p of paths) objek.delete(p);
    },
    async buatUrlUnduh(path, detik, nama) {
      if (!objek.has(path)) throw new Error("tidak ada");
      return `https://contoh.supabase.co/storage/v1/object/sign/order-files/${path}?token=d&download=${encodeURIComponent(nama)}&exp=${detik}`;
    },
  };
}
