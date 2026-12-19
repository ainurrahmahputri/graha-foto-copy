import { getRepo, getStorage, getStorageBukti } from "../repositories/index.js";
import * as bukti from "../services/bukti.js";
import { isAdmin, wajibAdmin } from "../middleware/admin.js";
import { wajibKlien } from "../middleware/klien.js";
import * as svc from "../services/pesanan.js";
import { jadwalkan } from "../services/analisisLatar.js";

export async function buat(req, res) {
  res.status(201).json(await svc.buatPesanan(getRepo(), getStorage(), req.clientId, req.body));
}

export async function urlUpload(req, res) {
  res.json(await svc.buatUrlUploadUlang(getRepo(), getStorage(), req.params.code, req.clientId));
}

export async function uploadSelesai(req, res) {
  const o = await svc.konfirmasiUpload(getRepo(), getStorage(), req.params.code, req.clientId, { jadwalkan });
  res.status(o.statusAnalisis === "dihitung" ? 202 : 200).json(o); // 202: sedang dianalisis, lanjutkan polling
}

export async function status(req, res) {
  res.set("Cache-Control", "no-store");
  res.json(await svc.statusPesanan(getRepo(), req.params.code, { clientId: req.clientId, admin: !!req.admin }));
}

export async function analisisUlang(req, res) {
  res.status(202).json(await svc.analisisUlang(getRepo(), req.params.code, { jadwalkan }));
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

export async function urlUnggahBukti(req, res) {
  res.json(await bukti.urlUnggahBukti(getRepo(), getStorageBukti(), req.params.code, req.clientId));
}

export async function konfirmasiBukti(req, res) {
  res.json(await bukti.konfirmasiBukti(getRepo(), getStorageBukti(), req.params.code, req.clientId, req.body));
}

export async function lihatBukti(req, res) {
  res.json(await bukti.urlLihatBukti(getRepo(), getStorageBukti(), req.params.code));
}

export { wajibAdmin, wajibKlien };
