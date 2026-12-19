/*
  Bukti bayar: pelanggan mengunggah foto struk lewat signed URL ke bucket privat "bukti-bayar",
  admin membukanya dari dashboard. Pengecekan bukti dilakukan manual oleh admin.
*/
import { POLA_KODE } from "../utils/kode.js";
import { TidakDitemukanError, ValidasiError } from "../utils/errors.js";
import { detailPesanan } from "./pesanan.js";

const METODE = ["qris", "ewallet", "bank"];
const path = (code) => `orders/${code}/bukti.jpg`;

async function ambil(repo, code, clientId = null) {
  if (!POLA_KODE.test(code)) throw new TidakDitemukanError();
  const o = await repo.getByCode(code);
  if (!o || (clientId !== null && o.client_id !== clientId)) throw new TidakDitemukanError();
  return o;
}
function bolehBayar(o) {
  if (o.status_analisis !== "siap") throw new ValidasiError("Harga pesanan ini belum siap.", 409);
  if (o.tahap) throw new ValidasiError("Pesanan ini sudah diproses toko.", 409);
  if (o.status === "selesai") throw new ValidasiError("Pesanan ini sudah selesai.", 409);
}

export async function urlUnggahBukti(repo, storage, code, clientId) {
  bolehBayar(await ambil(repo, code, clientId));
  return storage.buatUrlUpload(path(code));
}

export async function konfirmasiBukti(repo, storage, code, clientId, body) {
  const o = await ambil(repo, code, clientId);
  bolehBayar(o);
  if (!METODE.includes(body?.metode)) throw new ValidasiError("Metode pembayaran tidak valid.");
  const ada = (await storage.daftarObjek(`orders/${code}`)).some((x) => x.nama === "bukti.jpg" && x.ukuran > 0);
  if (!ada) throw new ValidasiError("Foto bukti belum terunggah. Coba kirim lagi.");
  await repo.updateOrder(o.id, { metode_bayar: body.metode, bukti_at: new Date().toISOString() });
  return detailPesanan(repo, code, { clientId });
}

export async function urlLihatBukti(repo, storage, code) {
  const o = await ambil(repo, code);
  if (!o.bukti_at) throw new TidakDitemukanError("Bukti belum dikirim.");
  return { url: await storage.buatUrlUnduh(path(code), 300, `bukti-${code}.jpg`) };
}
