import os
import secrets
import sys
from typing import Optional

import pymupdf
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from app.class_detector import ColorTariffDetector
from app.saran_ai import buat_saran


class RincianHalaman(BaseModel):
    persen_warna: float = Field(ge=0, le=100, description="Persentase estimasi warna pada halaman")
    kelas_tarif: int = Field(description="Kelas tarif: 0, 10, 30, 70, atau 100")
    confidence: float = Field(ge=0, le=1, description="Keyakinan prediksi klasifikasi")
    halaman: int = Field(ge=1, description="Nomor halaman")


class HealthResponse(BaseModel):
    status: str
    model: str
    device: str


class PredictResponse(BaseModel):
    nama_file: str
    total_halaman: int = Field(ge=1)
    rincian: list[RincianHalaman]
    saran: Optional[str] = None


class ErrorResponse(BaseModel):
    detail: str


app = FastAPI(title="API Deteksi Warna Dokumen", version="2.0")

# Izinkan akses dari aplikasi frontend/backend (sesuaikan origin jika sudah production)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Muat model sekali saat server start (gunakan bobot CustomDualHeadCNN terbaik)
detector = ColorTariffDetector(weights_path="models/best_custom_5block.pth")

bearer_scheme = HTTPBearer(auto_error=False, description="Masukkan AI_API_KEY sebagai Bearer token")


def periksa_kunci(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
):
    kunci = os.environ.get("AI_API_KEY", "").strip()
    if kunci:
        token = credentials.credentials if credentials else ""
        if not secrets.compare_digest(token, kunci):
            raise HTTPException(status_code=401, detail="Kunci akses tidak valid.")


@app.get("/", response_model=HealthResponse)
def health_check():
    return {
        "status": "ok",
        "model": "CustomDualHeadCNN",
        "device": str(detector.device),
    }


@app.post(
    "/predict",
    response_model=PredictResponse,
    response_model_exclude_unset=True,
    dependencies=[Depends(periksa_kunci)],
    responses={
        400: {"model": ErrorResponse, "description": "File kosong atau format tidak didukung."},
        401: {"model": ErrorResponse, "description": "Token Bearer tidak valid atau tidak diberikan."},
        422: {"model": ErrorResponse, "description": "Berkas rusak, terlalu panjang, atau gagal diproses."},
    },
)
async def predict_document(
    file: UploadFile = File(...),
    saran: bool = Form(True, description="Saran AI otomatis disertakan. Isi false untuk mematikannya"),
):
    filename = (file.filename or "").lower()
    file_bytes = await file.read()

    if not file_bytes:
        raise HTTPException(status_code=400, detail="File kosong.")

    try:
        if filename.endswith(".pdf"):
            with pymupdf.open(stream=file_bytes, filetype="pdf") as doc:
                if len(doc) > 300:
                    raise HTTPException(
                        status_code=422,
                        detail="PDF terlalu panjang. Maksimal 300 halaman.",
                    )
            result = detector.predict_pdf_bytes(file_bytes)
        elif filename.endswith((".jpg", ".jpeg", ".png")):
            result = detector.predict_image_bytes(file_bytes)
        else:
            raise HTTPException(
                status_code=400,
                detail="Format file tidak didukung. Gunakan PDF, JPG, atau PNG.",
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=422,
            detail=f"Gagal memproses file (kemungkinan file rusak): {str(e)}",
        )
    finally:
        await file.close()

    if saran:
        try:
            result["saran"] = await run_in_threadpool(buat_saran, file_bytes, filename, result["rincian"])
        except Exception as e:
            print(f"[saran_ai] {type(e).__name__}: {e}", file=sys.stderr)
            result["saran"] = None

    return {
        "nama_file": file.filename,
        **result,
    }