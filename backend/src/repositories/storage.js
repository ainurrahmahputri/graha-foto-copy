/*
  Akses ke Supabase Storage (bucket privat order-files).
  Frontend tidak pernah memegang key: ia hanya menerima signed upload URL per berkas.
*/
import { getSupabase, BUCKET_BERKAS } from "../config/supabase.js";

export class StorageError extends Error {
  constructor(error) {
    super(`Storage: ${error.message}`);
    this.name = "StorageError";
    this.status = 500; // detail disembunyikan dari pengguna oleh middleware/error.js
  }
}

export function buatStorageSupabase(db = getSupabase(), bucket = BUCKET_BERKAS) {
  const b = () => db.storage.from(bucket);
  return {
    /** Signed URL untuk mengunggah satu berkas (berlaku 2 jam, ketentuan Supabase). */
    async buatUrlUpload(path) {
      const { data, error } = await b().createSignedUploadUrl(path, { upsert: true });
      if (error) throw new StorageError(error);
      return { signedUrl: data.signedUrl, token: data.token, path: data.path };
    },
    /** Daftar objek dalam satu folder: nama, ukuran, dan tipe file. */
    async daftarObjek(folder) {
      const { data, error } = await b().list(folder, { limit: 100 });
      if (error) throw new StorageError(error);
      return (data ?? [])
        .filter((o) => o.metadata) // abaikan placeholder folder
        .map((o) => ({ nama: o.name, ukuran: o.metadata.size ?? 0, mimetype: o.metadata.mimetype ?? null }));
    },
    /** Mengunduh isi berkas (dipakai saat mengirim ke layanan model). */
    async unduh(path) {
      const { data, error } = await b().download(path);
      if (error) throw new StorageError(error);
      return Buffer.from(await data.arrayBuffer());
    },
    /** Menghapus beberapa berkas sekaligus. */
    async hapus(paths) {
      if (!paths.length) return;
      const { error } = await b().remove(paths);
      if (error) throw new StorageError(error);
    },
    /** Signed URL untuk mengunduh berkas (dipakai admin). */
    async buatUrlUnduh(path, detik, namaUnduh) {
      const { data, error } = await b().createSignedUrl(path, detik, { download: namaUnduh });
      if (error) throw new StorageError(error);
      return data.signedUrl;
    },
  };
}
