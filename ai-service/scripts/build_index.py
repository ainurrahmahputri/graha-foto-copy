#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

import numpy as np

BASE_DIR = Path(__file__).resolve().parent.parent
KNOWLEDGE_DIR = BASE_DIR / "knowledge"
OUTPUT_DIR = BASE_DIR / "models" / "rag_index"


def chunk_markdown(path: Path) -> list[dict]:
    chunks = []
    current = []
    title = path.stem
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            if current:
                text = "\n".join(current).strip()
                if text:
                    chunks.append({"source": path.name, "title": title, "text": text})
                current = []
        else:
            current.append(line)
    if current:
        chunks.append({"source": path.name, "title": title, "text": "\n".join(current).strip()})
    return chunks


def main() -> int:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("ERROR: GEMINI_API_KEY belum disetel. Isi environment atau .env terlebih dahulu.", file=sys.stderr)
        return 2

    try:
        import faiss
        from google import genai
        from google.genai import types
    except ImportError as exc:
        print(f"ERROR: dependency belum tersedia: {exc}", file=sys.stderr)
        print("Jalankan: pip install -r requirements.txt", file=sys.stderr)
        return 2

    md_files = sorted(KNOWLEDGE_DIR.glob("*.md"))
    if not md_files:
        print(f"ERROR: tidak ada file Markdown di {KNOWLEDGE_DIR}", file=sys.stderr)
        return 2

    chunks = []
    for path in md_files:
        chunks.extend(chunk_markdown(path))

    client = genai.Client(api_key=api_key)
    vectors = []
    for chunk in chunks:
        try:
            result = client.models.embed_content(
                model="gemini-embedding-001",
                contents=chunk["text"],
                config=types.EmbedContentConfig(
                    task_type="RETRIEVAL_DOCUMENT",
                    output_dimensionality=3072,
                ),
            )
        except Exception as exc:
            try:
                client = genai.Client(api_key=api_key, http_options=types.HttpOptions(api_version="v1beta"))
                result = client.models.embed_content(
                    model="gemini-embedding-001",
                    contents=chunk["text"],
                    config=types.EmbedContentConfig(task_type="RETRIEVAL_DOCUMENT", output_dimensionality=3072),
                )
            except Exception:
                print(f"ERROR: embedding gagal untuk chunk dari {chunk['source']}: {exc}", file=sys.stderr)
                return 1
        embedding = result.embeddings[0].values
        vec = np.asarray(embedding, dtype="float32")
        norm = np.linalg.norm(vec)
        if norm > 0:
            vec = vec / norm
        vectors.append(vec)

    matrix = np.vstack(vectors).astype("float32")
    index = faiss.IndexFlatIP(matrix.shape[1])
    index.add(matrix)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    faiss.write_index(index, str(OUTPUT_DIR / "index.faiss"))
    (OUTPUT_DIR / "chunks.json").write_text(json.dumps(chunks, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Berhasil membangun {len(chunks)} chunk dan indeks FAISS di {OUTPUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
