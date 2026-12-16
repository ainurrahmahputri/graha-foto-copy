import sys

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from app.class_detector import ColorTariffDetector
from app.saran_ai import buat_saran

app = FastAPI(title="API Deteksi Warna Dokumen", version="2.0")

# Izinkan akses dari aplikasi frontend/backend (sesuaikan origin jika sudah production)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Muat model sekali saat server start (gunakan bobot CustomDualHeadCNN terbaik)
detector = ColorTariffDetector(weights_path="models/best_custom_5block_tuned.pth")


@app.get("/")
def health_check():
    return {
        "status": "ok",
        "model": "CustomDualHeadCNN",
        "device": str(detector.device),
    }


@app.post("/predict")
async def predict_document(
    file: UploadFile = File(...),
    saran: bool = Form(False, description="true: sertakan saran AI (halaman berkas dikirim ke Gemini)"),
):
    filename = (file.filename or "").lower()
    file_bytes = await file.read()

    if not file_bytes:
        raise HTTPException(status_code=400, detail="File kosong.")

    try:
        if filename.endswith(".pdf"):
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