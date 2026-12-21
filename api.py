"""api.py: the backend. Serves the web page and answers its searches from Postgres.

Run it:  .venv/bin/uvicorn api:app --port 8000     then open http://localhost:8000
"""

import time

from fastapi import FastAPI, Query
from fastapi.staticfiles import StaticFiles

from retrieve import closest_line, library, on_topic, search

app = FastAPI(title="Chassis Code")


@app.get("/api/health")
def health():
    return {"chunks": len(library()[1])}


@app.get("/api/search")
def api_search(q: str = Query(min_length=2, max_length=300), top: int = Query(6, ge=1, le=20)):
    start = time.perf_counter()
    results = search(q, top)
    line, sure = closest_line(q, results), on_topic(q)
    for hit in results:
        hit["text"] = hit["text"].partition("\n")[2]      # the page draws the label itself
    return {"results": results, "line": line, "onTopic": sure, "ms": round((time.perf_counter() - start) * 1000)}


# Last, so it only catches addresses the API didn't. Same files GitHub Pages serves.
app.mount("/", StaticFiles(directory="docs", html=True), name="page")
