import { getRepo, getStorage } from "../repositories/index.js";
import { isAdmin, wajibAdmin } from "../middleware/admin.js";
import { wajibKlien } from "../middleware/klien.js";
import * as svc from "../services/pesanan.js";

export async function buat(req, res) {
  res.status(201).json(await svc.buatPesanan(getRepo(), getStorage(), req.clientId, req.body));
}

export async function urlUpload(req, res) {
  res.json(await svc.buatUrlUploadUlang(getRepo(), getStorage(), req.params.code, req.clientId));
}

export async function uploadSelesai(req, res) {
  res.json(await svc.konfirmasiUpload(getRepo(), getStorage(), req.params.code, req.clientId));
}

export async function milikSaya(req, res) {
  res.json(await svc.daftarMilik(getRepo(), req.clientId));
}

export async function daftar(req, res) {
  res.json(await svc.daftarSemua(getRepo(), req.query));
}

// Admin melihat semua pesanan; pelanggan hanya pesanannya sendiri (butuh X-Client-Id).
export function aksesDetail(req, res, next) {
  if (isAdmin(req)) {
    req.admin = true;
    return next();
  }
  return wajibKlien(req, res, next);
}

export async function detail(req, res) {
  res.json(await svc.detailPesanan(getRepo(), req.params.code, { clientId: req.clientId, admin: !!req.admin }));
}

export async function ubah(req, res) {
  res.json(await svc.ubahPesanan(getRepo(), req.params.code, req.body));
}

export async function unduhBerkas(req, res) {
  res.json(await svc.urlUnduhBerkas(getRepo(), getStorage(), req.params.code, req.params.idx));
}

export { wajibAdmin, wajibKlien };
