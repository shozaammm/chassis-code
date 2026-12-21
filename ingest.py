"""ingest.py: saved pages -> chunks -> meaning numbers -> Postgres. Run it again whenever the chunking changes."""

from collections import Counter
from pathlib import Path

from chunker import build_chunks
from db import connect
from embed import embed_chunks

COLUMNS = ["brand", "car", "generation", "section", "kind", "part", "parts", "url", "revid", "text", "embedding"]


def main():
    chunks = build_chunks()
    for chunk, vector in zip(chunks, embed_chunks([c["text"] for c in chunks])):
        chunk["embedding"] = "[" + ",".join(f"{x:.6f}" for x in vector) + "]"
    slots = ", ".join(f"%({name})s" for name in COLUMNS)
    with connect() as conn:                     # all or nothing: an error undoes everything
        conn.execute(Path("schema.sql").read_text())
        with conn.cursor() as cur:
            cur.executemany(f"INSERT INTO chunks ({', '.join(COLUMNS)}) VALUES ({slots})", chunks)
    print("Stored", len(chunks), "chunks from", len({c["car"] for c in chunks}), "cars")
    for brand, count in Counter(c["brand"] for c in chunks).most_common():
        print(f"  {count:4}  {brand}")


if __name__ == "__main__":
    main()
