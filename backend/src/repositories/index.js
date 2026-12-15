import { buatRepoSupabase } from "./supabase.js";

let repo = null;

/** Repo yang dipakai aplikasi. Dibuat saat pertama dipakai (503 bila Supabase belum dikonfigurasi). */
export function getRepo() {
  if (!repo) repo = buatRepoSupabase();
  return repo;
}

/** Mengganti repo, hanya untuk pengujian. */
export function setRepo(r) {
  repo = r;
}
