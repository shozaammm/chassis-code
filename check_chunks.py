"""check_chunks.py: did every car make it into the database, with the right generation?

Run after ingest.py. Silent data loss is the worst RAG bug: the AI can't use a page that
never got stored, and nothing tells you it's missing.
"""

import sys

from cars import CARS
from db import connect
from fetch import path_for

with connect() as conn:
    rows = conn.execute("SELECT * FROM chunks").fetchall()


def generations(car):
    return {r["generation"] for r in rows if r["car"] == car and r["generation"]}


def says(car, generation, *words):
    """Do these words all appear in chunks about this one generation?"""
    text = " ".join(r["text"] for r in rows if r["car"] == car and generation in r["generation"])
    return all(w in text for w in words)


not_saved = [title for _, title in CARS if not path_for(title).exists()]
per_page = {}
for r in rows:
    per_page[r["revid"]] = per_page.get(r["revid"], 0) + 1
thin = [r["car"] for r in rows if per_page[r["revid"]] < 4]

checks = {
    f"Every car's page is downloaded (missing: {not_saved or 'none'})": not not_saved,
    f"Every car has at least 4 chunks (thin: {sorted(set(thin)) or 'none'})": not thin,
    "Every page produced chunks": len(per_page) == len({path_for(t) for _, t in CARS}),
    "No chunk is too long to embed": max(len(r["text"]) for r in rows) < 2000,
    "BMW M3 has all 6 generations": len(generations("BMW M3")) == 6,
    "BMW M5 has all 7 generations": len(generations("BMW M5")) == 7,
    "Porsche 911 GT3 is split into 996/997/991/992":
        all(any(g.startswith(n) for g in generations("Porsche 911 GT3")) for n in ("996", "997", "991", "992")),
    "E46 M3 has its own engine (S54), and the E92's (S65) isn't filed under it":
        says("BMW M3", "E46", "S54") and not says("BMW M3", "E46", "S65"),
    "E92 M3 has its own engine (S65)": says("BMW M3", "E92", "S65"),
    "Numbers survive the clean-up (2,630 mm)": says("Mercedes-AMG GT", "C190", "Wheelbase: 2,630 mm"),
}
for name, passed in checks.items():
    print("PASS" if passed else "FAIL", name)
sys.exit(0 if all(checks.values()) else 1)
