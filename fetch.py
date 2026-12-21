"""fetch.py: download each car's Wikipedia article once and keep a copy in data/wiki/.

Working from saved copies means the test scores don't move just because someone edited
a page. Each copy keeps its revision number, so every answer can link to the exact text.
Delete a file and run again to refresh it.
"""

import json
import re
import time
from pathlib import Path

import requests

from cars import CARS

FOLDER = Path("data/wiki")
API = "https://en.wikipedia.org/w/api.php"
HEADERS = {"User-Agent": "car-rag-learning-project/0.1 (python-requests)"}


def path_for(title):
    return FOLDER / (re.sub(r"[^\w]+", "_", title).strip("_") + ".json")


def fetch(car):
    brand, title = car
    path = path_for(title)
    if path.exists():
        return "cached", title
    params = {"action": "parse", "format": "json", "formatversion": 2, "page": title,
              "prop": "text|revid", "redirects": 1}
    for attempt in range(8):
        reply = requests.get(API, params=params, headers=HEADERS, timeout=30)
        if reply.status_code == 200 and "parse" in reply.json():
            page = reply.json()["parse"]
            path.write_text(json.dumps({
                "brand": brand, "title": page["title"], "revid": page["revid"],
                "url": f"https://en.wikipedia.org/w/index.php?oldid={page['revid']}",
                "html": page["text"]}, ensure_ascii=False))
            return "downloaded", title
        # Asked too fast. Wikipedia says how long to wait, so wait that long.
        time.sleep(int(reply.headers.get("retry-after", 5)) + 1)
    return "FAILED", title


if __name__ == "__main__":
    FOLDER.mkdir(parents=True, exist_ok=True)
    results = []
    for car in CARS:                                  # one at a time: be polite to Wikipedia
        results.append(fetch(car))
        print(*results[-1], flush=True)
        if results[-1][0] != "cached":
            time.sleep(1)
    for state in ("downloaded", "cached", "FAILED"):
        names = [t for s, t in results if s == state]
        print(state, len(names), names if state == "FAILED" else "")
