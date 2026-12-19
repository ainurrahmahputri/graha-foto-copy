import os
import secrets
import sys
from typing import Optional

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from app.class_detector import ColorTariffDetector
from app.rag import chat as rag_chat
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
    total_halaman: int = Field(ge=1, le=300)
    rincian: list[RincianHalaman]
    saran: Optional[str] = None


class ChatRequest(BaseModel):
    pesan: str = Field(min_length=1, max_length=2000)


class ChatResponse(BaseModel):
    intent: str
    jawaban: str
    sumber: list[str] = Field(default_factory=list)


class ErrorResponse(BaseModel):
    detail: str


app = FastAPI(title="API Deteksi Warna Dokumen", version="2.1")

# Izinkan akses dari aplikasi frontend/backend (sesuaikan origin jika sudah production)
cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Muat model sekali saat server start (gunakan bobot CustomDualHeadCNN terbaik)
detector = ColorTariffDetector(weights_path="models/best_custom_5block.pth")

bearer_scheme = HTTPBearer(auto_error=False, description="Masukkan AI_API_KEY sebagai Bearer token")


def periksa_kunci(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
):
    kunci = os.getenv("AI_API_KEY", "").strip()
    if kunci:
        token = credentials.credentials if credentials else ""
        if not secrets.compare_digest(token, kunci):
            raise HTTPException(status_code=401, detail="Kunci akses tidak valid.")
        return

    allow_local = os.getenv("ALLOW_UNAUTH_LOCAL", "false").strip().lower() == "true"
    client_host = getattr(request.client, "host", "") if request.client else ""
    if allow_local and client_host in {"127.0.0.1", "::1", "localhost"}:
        return

    raise HTTPException(
        status_code=401,
        detail="AI_API_KEY belum disetel. Set ALLOW_UNAUTH_LOCAL=true hanya untuk localhost.",
    )


def _ukuran_upload_batas() -> int:
    try:
        return max(1, int(os.getenv("MAX_UPLOAD_MB", "20")))
    except ValueError:
        return 20


def _validasi_magic_bytes(data: bytes, filename: str) -> str:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        if not data.startswith(b"%PDF-"):
            raise HTTPException(status_code=415, detail="Isi berkas bukan PDF yang valid.")
        return "pdf"
    if lower.endswith((".jpg", ".jpeg")):
        if not data.startswith(b"\xff\xd8\xff"):
            raise HTTPException(status_code=415, detail="Isi berkas bukan JPEG yang valid.")
        return "jpg"
    if lower.endswith(".png"):
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise HTTPException(status_code=415, detail="Isi berkas bukan PNG yang valid.")
        return "png"
    raise HTTPException(status_code=400, detail="Format file tidak didukung. Gunakan PDF, JPG, atau PNG.")


@app.get("/", response_model=HealthResponse)
def health_check():
    return {"status": "ok", "model": "CustomDualHeadCNN", "device": str(detector.device)}


@app.post(
    "/predict",
    response_model=PredictResponse,
    response_model_exclude_unset=True,
    dependencies=[Depends(periksa_kunci)],
    responses={
        400: {"model": ErrorResponse, "description": "File kosong atau format tidak didukung."},
        401: {"model": ErrorResponse, "description": "Token Bearer tidak valid."},
        413: {"model": ErrorResponse, "description": "Ukuran file melebihi batas."},
        415: {"model": ErrorResponse, "description": "Magic bytes tidak sesuai format."},
        422: {"model": ErrorResponse, "description": "PDF terlalu panjang atau berkas gagal diproses."},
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

    max_bytes = _ukuran_upload_batas() * 1024 * 1024
    if len(file_bytes) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Ukuran file melebihi {_ukuran_upload_batas()} MB.")

    try:
        jenis = _validasi_magic_bytes(file_bytes, filename)
        if jenis == "pdf":
            result = detector.predict_pdf_bytes(file_bytes)
        else:
            result = detector.predict_image_bytes(file_bytes)
    except HTTPException:
        raise
    except Exception as exc:
        message = str(exc)
        if "300 halaman" in message:
            raise HTTPException(status_code=422, detail=message)
        raise HTTPException(status_code=422, detail=f"Gagal memproses file (kemungkinan file rusak): {message}")
    finally:
        await file.close()

    if saran:
        try:
            result["saran"] = await run_in_threadpool(buat_saran, file_bytes, filename, result["rincian"])
        except Exception as exc:
            print(f"[saran_ai] {type(exc).__name__}: {exc}", file=sys.stderr)
            result["saran"] = None

    return {"nama_file": file.filename, **result}


@app.post(
    "/chat",
    response_model=ChatResponse,
    dependencies=[Depends(periksa_kunci)],
    responses={
        400: {"model": ErrorResponse, "description": "Request chat tidak valid."},
        401: {"model": ErrorResponse, "description": "Token Bearer tidak valid."},
        422: {"model": ErrorResponse, "description": "Gagal memproses pertanyaan chatbot."},
        503: {"model": ErrorResponse, "description": "Indeks RAG atau Gemini belum siap."},
    },
)
async def chat(request: ChatRequest):
    try:
        jawaban, intent = rag_chat(request.pesan.strip())
        return ChatResponse(intent=intent, jawaban=jawaban.jawaban, sumber=jawaban.sumber)
    except RuntimeError as exc:
        message = str(exc)
        if "Indeks RAG" in message or "faiss-cpu" in message or "GEMINI_API_KEY" in message or "Batas harian" in message:
            status = 503 if "Batas harian" not in message else 429
            raise HTTPException(status_code=status, detail=message)
        raise HTTPException(status_code=422, detail=message)