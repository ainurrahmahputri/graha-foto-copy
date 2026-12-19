import io
import pymupdf
import torch
import torch.nn as nn
from PIL import Image
from torchvision import transforms

IMG_SIZE = 384
KELAS_LIST = [0, 10, 30, 70, 100]
IDX_TO_KELAS = {i: k for i, k in enumerate(KELAS_LIST)}


class CustomDualHeadCNN(nn.Module):
    def __init__(
        self,
        num_classes: int = 5,
        channels: tuple = (32, 64, 128, 256, 512),
        dropout: float = 0.2,
    ):
        super().__init__()
        blocks = []
        in_ch = 3
        for out_ch in channels:
            blocks.extend([
                nn.Conv2d(in_ch, out_ch, kernel_size=3, stride=1, padding=1, bias=False),
                nn.BatchNorm2d(out_ch),
                nn.GELU(),
                nn.MaxPool2d(kernel_size=2, stride=2),
            ])
            in_ch = out_ch

        self.features = nn.Sequential(*blocks)
        self.pool = nn.Sequential(
            nn.AdaptiveAvgPool2d(1),
            nn.Flatten(),
        )
        self.reg_head = nn.Sequential(
            nn.Dropout(dropout),
            nn.Linear(in_ch, 128),
            nn.GELU(),
            nn.Linear(128, 1),
            nn.Sigmoid(),
        )
        self.cls_head = nn.Sequential(
            nn.Dropout(dropout),
            nn.Linear(in_ch, 128),
            nn.GELU(),
            nn.Linear(128, num_classes),
        )

    def forward(self, x):
        feat = self.pool(self.features(x))
        pct = self.reg_head(feat).squeeze(-1)
        logits = self.cls_head(feat)
        return pct, logits


class ColorTariffDetector:
    def __init__(self, weights_path: str):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.model = CustomDualHeadCNN(
            num_classes=len(KELAS_LIST),
            channels=(32, 64, 128, 256, 512),
            dropout=0.2,
        ).to(self.device)

        state_dict = torch.load(weights_path, map_location=self.device, weights_only=True)
        self.model.load_state_dict(state_dict)
        self.model.eval()

        self.transform = transforms.Compose([
            transforms.Resize((IMG_SIZE, IMG_SIZE), interpolation=transforms.InterpolationMode.BILINEAR),
            transforms.ToTensor(),
        ])

    def predict_pil(self, img: Image.Image) -> dict:
        tensor = self.transform(img.convert("RGB")).unsqueeze(0).to(self.device)
        with torch.no_grad():
            pred_pct, pred_logits = self.model(tensor)
            pct = round(float(pred_pct.item() * 100.0), 2)
            probs = torch.softmax(pred_logits, dim=1)
            cls_idx = int(probs.argmax(dim=1).item())
            confidence = round(float(probs.max().item()), 4)
            kelas = IDX_TO_KELAS[cls_idx]

        return {
            "persen_warna": pct,
            "kelas_tarif": kelas,
            "confidence": confidence,
        }

    def predict_image_bytes(self, image_bytes: bytes) -> dict:
        with Image.open(io.BytesIO(image_bytes)) as im:
            hasil = self.predict_pil(im)
        hasil["halaman"] = 1
        return {
            "total_halaman": 1,
            "rincian": [hasil],
        }

    def predict_pdf_bytes(self, pdf_bytes: bytes, dpi: int = 72) -> dict:
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        rincian = []

        try:
            if len(doc) > 300:
                raise ValueError("PDF terlalu panjang. Maksimal 300 halaman.")
            for idx, page in enumerate(doc):
                pix = page.get_pixmap(dpi=dpi)
                pil_img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                hasil = self.predict_pil(pil_img)
                hasil["halaman"] = idx + 1
                rincian.append(hasil)
        finally:
            total_halaman = len(doc)
            doc.close()

        return {
            "total_halaman": total_halaman,
            "rincian": rincian,
        }