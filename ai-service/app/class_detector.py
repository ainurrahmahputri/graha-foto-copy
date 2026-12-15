import io
import pymupdf
import torch
import torch.nn as nn
from PIL import Image
from torchvision import models, transforms

KELAS_LIST = [0, 10, 30, 70, 100]
IDX_TO_KELAS = {i: k for i, k in enumerate(KELAS_LIST)}


class DualHeadColorNet(nn.Module):
    def __init__(self, num_classes: int = 5):
        super().__init__()
        # weights=None agar server tidak mengunduh bobot ImageNet dari internet saat startup
        self.backbone = models.convnext_tiny(weights=None)
        in_features = self.backbone.classifier[2].in_features
        self.backbone.classifier[2] = nn.Identity()

        self.reg_head = nn.Sequential(
            nn.Dropout(0.2),
            nn.Linear(in_features, 128),
            nn.GELU(),
            nn.Linear(128, 1),
            nn.Sigmoid(),
        )
        self.cls_head = nn.Sequential(
            nn.Dropout(0.2),
            nn.Linear(in_features, 128),
            nn.GELU(),
            nn.Linear(128, num_classes),
        )

    def forward(self, x):
        feat = self.backbone(x)
        pct = self.reg_head(feat).squeeze(-1)
        logits = self.cls_head(feat)
        return pct, logits


class ColorTariffDetector:
    def __init__(self, weights_path: str, tarif_per_kelas: dict[int, int] | None = None):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.model = DualHeadColorNet(num_classes=len(KELAS_LIST)).to(self.device)

        state_dict = torch.load(weights_path, map_location=self.device, weights_only=True)
        self.model.load_state_dict(state_dict)
        self.model.eval()

        self.transform = transforms.Compose([
            transforms.Resize((384, 384), interpolation=transforms.InterpolationMode.BILINEAR),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])

        # Sesuaikan nominal tarif cetak per halaman sesuai kebutuhan
        self.tarif_per_kelas = tarif_per_kelas or {
            0: 500,
            10: 1000,
            30: 1500,
            70: 2000,
            100: 2500,
        }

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
            "harga": self.tarif_per_kelas.get(kelas, 0),
        }

    def predict_image_bytes(self, image_bytes: bytes) -> dict:
        with Image.open(io.BytesIO(image_bytes)) as im:
            hasil = self.predict_pil(im)
        hasil["halaman"] = 1
        return {
            "total_halaman": 1,
            "total_harga": hasil["harga"],
            "rincian": [hasil],
        }

    def predict_pdf_bytes(self, pdf_bytes: bytes, dpi: int = 72, batch_size: int = 2) -> dict:
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        rincian = []
        total_harga = 0

        try:
            total_halaman = len(doc)
            for start in range(0, total_halaman, batch_size):
                batch_tensors = []
                end = min(start + batch_size, total_halaman)

                for page_idx in range(start, end):
                    pix = doc[page_idx].get_pixmap(dpi=dpi)
                    pil_img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                    batch_tensors.append(self.transform(pil_img))

                batch_tensor = torch.stack(batch_tensors).to(self.device)
                with torch.no_grad():
                    pred_pcts, pred_logits = self.model(batch_tensor)
                    probs = torch.softmax(pred_logits, dim=1)

                for i in range(batch_tensor.size(0)):
                    pct = round(float(pred_pcts[i].item() * 100.0), 2)
                    cls_idx = int(probs[i].argmax().item())
                    confidence = round(float(probs[i].max().item()), 4)
                    kelas = IDX_TO_KELAS[cls_idx]
                    harga = self.tarif_per_kelas.get(kelas, 0)

                    rincian.append({
                        "halaman": start + i + 1,
                        "persen_warna": pct,
                        "kelas_tarif": kelas,
                        "confidence": confidence,
                        "harga": harga,
                    })
                    total_harga += harga

                del batch_tensors, batch_tensor, pred_pcts, pred_logits, probs
        finally:
            doc.close()

        return {
            "total_halaman": total_halaman,
            "total_harga": total_harga,
            "rincian": rincian,
        }