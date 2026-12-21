"""export.py: pack the database into two small files, so the live site can search without a server.

  docs/data/chunks.json   the text and labels
  docs/data/vectors.bin   the meaning numbers, each squeezed from 4 bytes to 1

Run it after ingest.py whenever the data changes.
"""

import json
from pathlib import Path

import numpy as np

from db import connect

OUT = Path("docs/data")


def main():
    with connect() as conn:
        rows = conn.execute("SELECT brand, car, generation, section, kind, url, text, "
                            "embedding::text AS vector FROM chunks ORDER BY id").fetchall()
    vectors = np.array([json.loads(r.pop("vector")) for r in rows], dtype=np.float32)
    vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
    scale = 127 / np.abs(vectors).max()
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "vectors.bin").write_bytes(np.round(vectors * scale).astype(np.int8).tobytes())

    # Facts shared by a whole page are stored once, and each chunk points at its page.
    pages, chunks = {}, []
    for r in rows:
        page = pages.setdefault(r["url"], {"n": len(pages), "brand": r["brand"], "car": r["car"], "url": r["url"]})
        chunks.append([page["n"], r["generation"], r["section"], r["kind"], r["text"].partition("\n")[2]])
    data = {"pages": [{k: p[k] for k in ("brand", "car", "url")} for p in pages.values()], "chunks": chunks}
    (OUT / "chunks.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    for name in ("chunks.json", "vectors.bin"):
        print(name, (OUT / name).stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
