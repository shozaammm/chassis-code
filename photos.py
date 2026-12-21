"""photos.py: download the photo of every car and generation from Wikimedia Commons.

Each photo belongs to its photographer, so we keep their name and licence and show both
in the app. Two sizes are saved: large for car pages, small for lists.
"""

import io
import json
import re
import time
from pathlib import Path
from urllib.parse import unquote

import requests
from bs4 import BeautifulSoup
from PIL import Image

from chunker import tidy

PAGES, OUT, CREDITS = Path("data/wiki"), Path("docs/img"), Path("data/credits.json")
HEADERS = {"User-Agent": "car-rag-learning-project/0.1 (python-requests)"}


def file_of(img):
    """The Commons file name behind a thumbnail address."""
    m = re.search(r"/commons/(?:thumb/)?\w/\w\w/([^/?]+)", img["src"])
    return unquote(m[1]) if m else None


def key_of(name):
    """A short, safe file name for our own copy."""
    return re.sub(r"[^a-z0-9]+", "-", name.rsplit(".", 1)[0].lower()).strip("-")[:70]


def polite_get(url, **options):
    for _ in range(6):
        reply = requests.get(url, headers=HEADERS, timeout=40, **options)
        if reply.status_code != 429:
            break
        time.sleep(int(reply.headers.get("retry-after", 5)) + 1)
    return reply


def wanted():
    names = {}
    for page in sorted(PAGES.glob("*.json")):
        soup = BeautifulSoup(json.loads(page.read_text())["html"], "html.parser")
        for box in soup.select("table.infobox"):
            img = box.find("img", width=lambda w: w and int(w) > 150)
            if img and file_of(img):
                names[file_of(img)] = img
    return names


def fetch_credits(names):
    found, names = {}, list(names)
    for i in range(0, len(names), 40):
        data = polite_get("https://commons.wikimedia.org/w/api.php", params={
            "action": "query", "format": "json", "formatversion": 2, "prop": "imageinfo",
            "iiprop": "extmetadata|url", "titles": "|".join("File:" + n for n in names[i:i + 40])}).json()
        asked_as = {n["to"]: n["from"] for n in data["query"].get("normalized", [])}
        for page in data["query"]["pages"]:
            info = (page.get("imageinfo") or [None])[0]
            if not info:
                continue
            meta = {k: tidy(BeautifulSoup(str(v.get("value", "")), "html.parser").get_text(" "))
                    for k, v in info["extmetadata"].items() if k in ("Artist", "LicenseShortName")}
            name = asked_as.get(page["title"], page["title"])[5:]
            found[key_of(name)] = {"by": meta.get("Artist", "")[:70] or "Unknown",
                                   "licence": meta.get("LicenseShortName", ""), "page": info["descriptionurl"]}
        time.sleep(0.5)
    return found


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    names = wanted()
    CREDITS.write_text(json.dumps(fetch_credits(names), ensure_ascii=False, indent=1))
    failed = []
    for name, img in names.items():
        big, small = OUT / (key_of(name) + ".webp"), OUT / (key_of(name) + "-s.webp")
        if big.exists() and small.exists():
            continue
        original = int(img.get("data-file-width", 0))
        width = next((w for w in (1280, 960) if original > w), 330)
        reply = polite_get(re.sub(r"/\d+px-", f"/{width}px-", "https:" + img["src"].split("?")[0]))
        if not reply.ok:
            failed.append((name, reply.status_code))
            continue
        photo = Image.open(io.BytesIO(reply.content)).convert("RGB")
        photo.save(big, "WEBP", quality=74, method=6)
        photo.thumbnail((520, 520))
        photo.save(small, "WEBP", quality=70, method=6)
        time.sleep(0.25)
    print("photos", len(names), "failed", failed)


if __name__ == "__main__":
    main()
