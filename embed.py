"""embed.py: turn text into "meaning numbers" with a small free model that runs on this machine.

Texts with similar meaning get similar numbers, so "sounds great" can match "exhaust note".
Results are cached by content: only new or changed chunks are ever recomputed.
"""

import hashlib
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastembed import TextEmbedding

MODEL = "BAAI/bge-small-en-v1.5"
SIZE = 384
CACHE = Path("data/embeddings.npz")


@lru_cache(maxsize=1)
def model():
    return TextEmbedding(MODEL)


def embed_chunks(texts):
    cache = dict(np.load(CACHE)) if CACHE.exists() else {}
    keys = [hashlib.sha256((MODEL + t).encode()).hexdigest() for t in texts]
    todo = {k: t for k, t in zip(keys, texts) if k not in cache}
    if todo:
        # Similar lengths together: short texts aren't padded out to match long ones.
        order = sorted(todo, key=lambda k: len(todo[k]))
        vectors = model().embed([todo[k] for k in order], batch_size=32)
        cache.update(zip(order, vectors))
        np.savez(CACHE, **{k: cache[k] for k in set(keys)})
    return [cache[k] for k in keys]


@lru_cache(maxsize=512)
def embed_question(question):
    return next(iter(model().query_embed(question)))
