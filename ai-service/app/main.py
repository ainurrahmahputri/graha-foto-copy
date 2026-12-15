from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from app.class_detector import ColorTariffDetector

app = FastAPI(title="API Deteksi Tarif Warna Dokumen", version="1.0")

# Izinkan akses dari aplikasi frontend (sesuaikan origin jika sudah production)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Muat model sekali saat server start
BASE_DIR = Path(__file__).resolve().parent.parent
detector = ColorTariffDetector(weights_path=str(BASE_DIR / "models" / "best_dualhead_color.pth"))


@app.get("/")
def health_check():
    return {"status": "ok", "device": str(detector.device)}


@app.post("/predict")
async def predict_document(file: UploadFile = File(...)):
    filename = (file.filename or "").lower()
    file_bytes = await file.read()

    if not file_bytes:
        raise HTTPException(status_code=400, detail="File kosong.")

    if filename.endswith(".pdf"):
        result = detector.predict_pdf_bytes(file_bytes)
    elif filename.endswith((".jpg", ".jpeg", ".png")):
        result = detector.predict_image_bytes(file_bytes)
    else:
        raise HTTPException(
            status_code=400,
            detail="Format file tidak didukung. Gunakan PDF, JPG, atau PNG.",
        )

    return {
        "nama_file": file.filename,
        **result,
    }