import { buatRepoSupabase } from "./supabase.js";
import { buatStorageSupabase } from "./storage.js";

let repo = null;
let storage = null;

/** Repo yang dipakai aplikasi. Dibuat saat pertama dipakai (503 bila Supabase belum dikonfigurasi). */
export function getRepo() {
  if (!repo) repo = buatRepoSupabase();
  return repo;
}

/** Akses Storage yang dipakai aplikasi. */
export function getStorage() {
  if (!storage) storage = buatStorageSupabase();
  return storage;
}

/** Mengganti repo/storage, hanya untuk pengujian. */
export function setRepo(r) {
  repo = r;
}
export function setStorage(s) {
  storage = s;
}
