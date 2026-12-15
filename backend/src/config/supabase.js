/*
  Klien Supabase untuk backend.
  - Memakai service role key: melewati Row Level Security, jadi HANYA boleh ada di server.
    Jangan pernah dikirim ke frontend atau di-commit ke Git (.env sudah di-ignore).
  - Server tetap bisa start tanpa konfigurasi Supabase (health dan tarif tetap jalan);
    endpoint yang butuh database akan membalas 503 dengan pesan yang jelas.
*/
import { createClient } from "@supabase/supabase-js";

export const BUCKET_BERKAS = process.env.SUPABASE_BUCKET || "order-files";

export class DatabaseError extends Error {
  constructor(message) {
    super(message);
    this.name = "DatabaseError";
    this.status = 503;
    this.expose = true; // pesan aman ditampilkan ke pengguna
  }
}

export function supabaseTerkonfigurasi(env = process.env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Membuat klien baru dari env (tanpa cache). Dipakai langsung oleh pengujian. */
export function buatClient(env = process.env) {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new DatabaseError("Database belum dikonfigurasi. Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di backend/.env.");
  }
  let parsed;
  try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || !/^https?:$/.test(parsed.protocol)) {
    throw new DatabaseError("SUPABASE_URL tidak valid. Contoh: https://abcdefgh.supabase.co");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

let klien = null;

/** Klien bersama untuk seluruh aplikasi (dibuat sekali saat pertama dipakai). */
export function getSupabase() {
  if (!klien) klien = buatClient(process.env);
  return klien;
}

/** Mengecek koneksi dan keberadaan tabel orders. Dipakai GET /api/health/db. */
export async function cekDatabase(supabase = getSupabase()) {
  const { error } = await supabase.from("orders").select("id", { count: "exact", head: true });
  if (!error) return { status: "ok", database: "terhubung" };
  // 42P01 (Postgres) / PGRST205 (PostgREST): tabel belum ada
  if (error.code === "42P01" || error.code === "PGRST205") {
    throw new DatabaseError("Terhubung ke Supabase, tetapi tabel belum dibuat. Jalankan docs/database/schema.sql di SQL Editor.");
  }
  throw new DatabaseError("Database tidak bisa dihubungi. Periksa SUPABASE_URL, key, dan koneksi internet.");
}
