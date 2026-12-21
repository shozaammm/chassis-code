"""retrieve.py: find the best chunks for a question.

Three signals, merged into one ranking:
  keyword  finds exact names: "M139", "GT3 RS". Blind to meaning.
  meaning  finds ideas: "fast family SUV". Weak on part numbers.
  code     if the question names a chassis code (W205, E46, 992), that car goes first.

Try it:  .venv/bin/python retrieve.py "what engine is in the W206 C63?"
The live site runs the same steps in the browser: see docs/worker.js.
"""

import re
import sys
import time
from functools import lru_cache

import numpy as np
from rank_bm25 import BM25Okapi

from db import pool
from embed import embed_question, model

POOL = 40        # how many each search puts forward before merging
OFF_TOPIC = 0.58 # best meaning score below this: the question isn't about these cars
RRF = 60         # merging constant: the usual default, softens the gap between ranks
STOP = set("a an the is are was were of in on for to and or with what which who how does do did "
           "it its this that my me i you can should would has have at by from be as about".split())
CODE = re.compile(r"\b([a-z]{1,2}\d{2,3}|99\d)\b")     # w205, e46, l663, 992


def words(text):
    """Split text for keyword search, so "C 63", "C63" and "c-63" all count as the same thing."""
    text = text.lower()
    found = re.findall(r"[^\W_]+", text)
    joined = [a + b for a, b in re.findall(r"\b([a-z]{1,3})[ -](\d{1,3}[a-z]?)\b", text)]
    return [w for w in found + joined if w not in STOP]


def codes(text):
    return set(CODE.findall(text.lower()))


@lru_cache(maxsize=1)
def library():
    """Load every chunk once and build the keyword index in memory."""
    with pool().connection() as conn:
        rows = conn.execute("SELECT id, brand, car, generation, section, kind, url, text "
                            "FROM chunks ORDER BY id").fetchall()
    for row in rows:
        # A generation's own code beats the page's: they can differ.
        row["codes"] = codes(row["generation"]) or codes(row["car"])
    return {r["id"]: r for r in rows}, rows, BM25Okapi([words(r["text"]) for r in rows])


def by_keyword(question, limit=POOL):
    _, rows, index = library()
    scores = index.get_scores(words(question))
    return [rows[i]["id"] for i in np.argsort(-scores, kind="stable")[:limit] if scores[i] > 0]


def by_meaning(question, limit=POOL):
    vector = "[" + ",".join(map(str, embed_question(question))) + "]"
    with pool().connection() as conn:
        found = conn.execute("SELECT id FROM chunks ORDER BY embedding <=> %s::vector LIMIT %s",
                             (vector, limit)).fetchall()
    return [r["id"] for r in found]


def merge(*rankings):
    """Score by position, not raw score: high on both lists beats top of just one."""
    points = {}
    for ranking in rankings:
        for place, chunk_id in enumerate(ranking, start=1):
            points[chunk_id] = points.get(chunk_id, 0) + 1 / (RRF + place)
    return sorted(points, key=points.get, reverse=True)


def search(question, top=6, method="hybrid"):
    by_id, _, _ = library()
    keyword = by_keyword(question) if method != "meaning" else []
    meaning = by_meaning(question) if method != "keyword" else []
    ids = merge(keyword, meaning)
    asked = codes(question)
    if asked and method == "hybrid":
        ids.sort(key=lambda i: not (by_id[i]["codes"] & asked))   # keeps order within each group
    results = []
    for i in ids[:top]:
        row = {k: v for k, v in by_id[i].items() if k != "codes"}
        row["keyword_rank"] = keyword.index(i) + 1 if i in keyword else None
        row["meaning_rank"] = meaning.index(i) + 1 if i in meaning else None
        results.append(row)
    return results


def lines_of(hit):
    """Cut a passage into sentences, or a table into its rows."""
    body = hit["text"].partition("\n")[2].split("\n")
    if hit["kind"] == "text":
        body = [s.strip("- ") for line in body for s in re.split(r'(?<=[.!?])\s+(?=[A-Z"“])', line)]
    return [s for s in body if len(s) > 25]


def closest_line(question, hits, look_in=3):
    """The one line, from the top passages, that best fits the question. Quoted, never rewritten.

    Mostly meaning, plus a little for sharing the question's rarer words.
    """
    index = library()[2]
    lines = [(place, line) for place, hit in enumerate(hits[:look_in]) for line in lines_of(hit)]
    if not lines:
        return None
    ask = embed_question(question)
    vectors = np.array(list(model().embed([f"{hits[p]['car']}: {line}"[:600] for p, line in lines])))
    meaning = vectors @ ask / (np.linalg.norm(vectors, axis=1) * np.linalg.norm(ask))
    worth = {w: max(index.idf.get(w, 8), 0) for w in set(words(question))}
    total = sum(worth.values()) or 1
    shared = [sum(worth[w] for w in worth.keys() & set(words(line))) / total for _, line in lines]
    place, line = lines[int(np.argmax(meaning + 0.2 * np.array(shared)))]
    return {"place": place, "line": line}


def on_topic(question):
    """False when even the best passage is far from the question."""
    with pool().connection() as conn:
        vector = "[" + ",".join(map(str, embed_question(question))) + "]"
        best = conn.execute("SELECT max(1 - (embedding <=> %s::vector)) AS score FROM chunks", (vector,)).fetchone()["score"]
    return best >= OFF_TOPIC


if __name__ == "__main__":
    question = " ".join(sys.argv[1:])
    search("warm up")
    start = time.perf_counter()
    hits = search(question)
    took = (time.perf_counter() - start) * 1000
    for place, hit in enumerate(hits, start=1):
        label, _, body = hit["text"].partition("\n")
        print(f"\n{place}. {label}\n   {body[:300].replace(chr(10), ' ')}")
    print(f"\n{took:.0f} ms")
