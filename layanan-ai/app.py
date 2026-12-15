"""REST API layanan AI Graha Media. Dipanggil oleh backend Express, bukan langsung dari frontend.

Jalankan lokal:  uvicorn app:app --reload   lalu buka http://127.0.0.1:8000/docs
Pakai SATU worker: hitungan batas pemakaian disimpan di memori dan kembali ke nol saat server restart.
"""
import os
import secrets
import threading
import time
from collections import deque
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, field_validator

from catatan_ai import BATAS_KARAKTER, HasilCatatan, rapikan_catatan

BATAS_KLIEN = int(os.getenv("BATAS_KLIEN", "5"))
JENDELA_DETIK = int(os.getenv("JENDELA_DETIK", "600"))
BATAS_HARIAN = int(os.getenv("BATAS_HARIAN", "400"))
ZONA_KUOTA = ZoneInfo("America/Los_Angeles")  # kuota harian Gemini direset tengah malam waktu Pasifik

app = FastAPI(title="Layanan AI Graha Media", version="1.0.0")
bearer = HTTPBearer(auto_error=False)


class PembatasPemakaian:
    def __init__(self):
        self._kunci = threading.Lock()
        self._klien: dict[str, deque] = {}
        self._hari = None
        self._total = 0

    def cek(self, idKlien: str) -> Optional[str]:
        """Mencatat satu pemakaian. Mengembalikan pesan penolakan jika batas terlampaui."""
        with self._kunci:
            kini, hari = time.monotonic(), datetime.now(ZONA_KUOTA).date()
            if hari != self._hari:
                self._hari, self._total = hari, 0
            for k in [k for k, q in self._klien.items() if kini - q[-1] >= JENDELA_DETIK]:
                del self._klien[k]
            if self._total >= BATAS_HARIAN:
                return "Layanan AI sudah mencapai batas hari ini. Silakan isi opsi cetak secara manual."
            q = self._klien.setdefault(idKlien, deque())
            while q and kini - q[0] >= JENDELA_DETIK:
                q.popleft()
            if len(q) >= BATAS_KLIEN:
                return "Terlalu sering memakai fitur ini. Coba lagi nanti atau isi opsi cetak secara manual."
            q.append(kini)
            self._total += 1
            return None


pembatas = PembatasPemakaian()


class PermintaanCatatan(BaseModel):
    idKlien: str = Field(min_length=1, max_length=100, examples=["3f0c1c9e-5d0b-4c55-9d3e-0f6f2a7d1b11"])
    catatan: str = Field(min_length=1, max_length=BATAS_KARAKTER, examples=["print 2 rangkap, cover dilaminating"])

    @field_validator("idKlien", "catatan", mode="before")
    @classmethod
    def _rapikan(cls, v):
        return v.strip() if isinstance(v, str) else v


class Galat(BaseModel):
    message: str  # format error sama dengan backend Express (docs/API.md)


def periksa_kunci(kredensial: Optional[HTTPAuthorizationCredentials] = Depends(bearer)):
    benar = os.getenv("CATATAN_API_KEY", "")
    if not benar:
        raise HTTPException(500, "CATATAN_API_KEY belum dipasang di server.")
    if not kredensial or not secrets.compare_digest(kredensial.credentials.encode(), benar.encode()):
        raise HTTPException(401, "Kunci tidak valid.")


@app.exception_handler(HTTPException)
async def _galat_http(_: Request, e: HTTPException):
    return JSONResponse({"message": e.detail}, status_code=e.status_code)


@app.exception_handler(RequestValidationError)
async def _galat_input(_: Request, e: RequestValidationError):
    kolom = ", ".join(sorted({str(x["loc"][-1]) for x in e.errors()}))
    pesan = f"Input tidak valid: {kolom}. Catatan wajib diisi, maksimal {BATAS_KARAKTER} karakter."
    return JSONResponse({"message": pesan}, status_code=422)


@app.get("/health", summary="Cek apakah server hidup")
def health():
    return {"status": "ok"}


@app.post(
    "/catatan/baca",
    response_model=HasilCatatan,
    dependencies=[Depends(periksa_kunci)],
    responses={k: {"model": Galat} for k in (401, 422, 429, 503)},
    summary="Ubah catatan bebas pelanggan menjadi opsi cetak",
)
def baca_catatan(data: PermintaanCatatan):
    if pesan := pembatas.cek(data.idKlien):
        raise HTTPException(429, pesan)
    hasil = rapikan_catatan(data.catatan)
    if hasil.status == "gagal":
        raise HTTPException(503, hasil.pesan)
    return hasil
