"""catalogue.py: one tidy record per car, joining three sources into docs/data/cars.json.

  Wikipedia page   -> generations, dimensions, engines, short description
  photos.py        -> a credited photo for each generation
  india.py         -> price, power, boot, seats and variants of the version sold in India

Search answers questions. This file is what the car pages, filters and comparison read.
"""

import json
import re
from pathlib import Path

from bs4 import BeautifulSoup

import india
from cars import CARS
from chunker import GENERATION, SUB_GENERATION, infobox_lines, tidy
from fetch import path_for
from photos import CREDITS, file_of, key_of

OUT = Path("docs/data/cars.json")
SPECS = {"Production": "Built", "Body style": "Body", "Engine": "Engines", "Electric motor": "Electric motor",
         "Power output": "Power output", "Transmission": "Gearbox", "Layout": "Layout", "Battery": "Battery",
         "Electric range": "Electric range", "Wheelbase": "Wheelbase", "Length": "Length", "Width": "Width",
         "Height": "Height", "Kerb weight": "Weight", "Curb weight": "Weight", "Designer": "Designer"}
NOT_A_CAR = re.compile(r"concept|other |^(20\d\d|facelift)|update|refresh|^M3$|^SQ8$|^Drivetrain", re.I)

# Too close in size to tell apart. Autocar India lists the new Q7 separately, due late 2027.
KNOWN_OLDER = {"Audi Q7": "4M"}


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower().replace("š", "s").replace("á", "a")).strip("-")


def short_name(car, brand):
    """"BMW 3 Series (G20)" -> "3 Series"."""
    name = re.sub(r"\s*\(.*?\)", "", car).replace(brand, "", 1).strip()
    return re.sub(r"^Mercedes-", "", name) or car


def code_of(generation, car):
    """The short code enthusiasts use: "First generation (Typ 8U; 2011)" -> "8U"."""
    for text in (generation, car):
        for pattern in (r"^([BC]\d) \(", r"\bType? (\w{2,3})\b", r"(?:^|\()(9\d\d(?:\.\d)?)(?= GT|\))",
                        r"\b(?![VWI]\d{1,2}\b)([A-Z]{1,2}\d{1,3})\b" if text is generation else r"\(([A-Z]{1,2}\d{1,3})\b",
                        r"\(((?!\d{4})[A-Z0-9]{2,3})\b[;/) ]"):
            m = re.search(pattern, text)
            if m:
                return m[1]
    return ""


def years_of(text):
    m = re.search(r"\b(?:19|20)\d\d(?:\s?[–-]\s?(?:(?:19|20)\d\d|present))?", text)
    return m[0] if m else ""


def built(specs):
    """"March 2021 – present" -> "2021–present"."""
    text = specs.get("Built", "")
    years = re.findall(r"(?:19|20)\d\d|present", text)
    return "–".join(dict.fromkeys([years[0], years[1] if len(years) > 1 else ""])).strip("–") if years else ""


def heading_of(box):
    """Which generation a spec box belongs to, from the headings above it."""
    h2 = box.find_previous("h2")
    if not h2 or h2.get_text() == "Contents":
        return "", ""
    name, sub = tidy(h2.get_text()), ""
    h3 = box.find_previous("h3")
    if h3 and h3.find_previous("h2") is h2:
        sub = tidy(h3.get_text())
    if GENERATION.search(name):
        return name, name
    return (sub if SUB_GENERATION.search(sub) else ""), name


def summary(soup):
    for p in soup.select("div.mw-parser-output > p"):
        for note in p.select("sup, style"):
            note.decompose()
        text = tidy(p.get_text(" "))
        if len(text) > 80:
            text = re.sub(r"\s*\([^()]*(?:\([^()]*\)[^()]*)*\)", "", text)
            sentences = re.split(r"(?<=[a-z0-9])\. (?=[A-Z])", text)
            short = sentences[0]
            if len(sentences) > 1 and len(short) + len(sentences[1]) < 300:
                short += ". " + sentences[1]
            return short.replace(" 's", "'s").rstrip(".") + "."
    return ""


def millimetres(text):
    m = re.search(r"([\d,]{4,6})(?:\s*[–-]\s*([\d,]{4,6}))?\s*mm", text or "")
    return [int(x.replace(",", "")) for x in m.groups() if x] if m else []


def sold_generation(generations, facts):
    """Which generation India sells. It can be one behind, so match on length and wheelbase.

    A new generation nearly always changes these, while a price list never says "W167".
    """
    def gap(g):
        total = 0
        for key in ("Length", "Wheelbase"):
            ours, theirs = millimetres(facts["more"].get(key)), millimetres(g["specs"].get(key))
            if not ours or not theirs:
                return None
            low, high = min(theirs), max(theirs)
            total += max(low - ours[0], ours[0] - high, 0)
        return total
    gaps = [(gap(g), -n) for n, g in enumerate(generations)]
    known = [x for x in gaps if x[0] is not None]
    if gaps[-1][0] is None or not known or gaps[-1][0] <= 25:
        return len(generations) - 1
    return -min(known)[1]


def build(brand, title, credits):
    page = json.loads(path_for(title).read_text())
    soup = BeautifulSoup(page["html"], "html.parser")
    car = page["title"]
    lead, generations = None, {}
    for box in soup.select("table.infobox"):
        label, heading = heading_of(box)
        if re.search(r"motorsport|racing", heading, re.I) or (label and NOT_A_CAR.search(label)):
            continue
        img = box.find("img", width=lambda w: w and int(w) > 150)
        photo = key_of(file_of(img)) if img and file_of(img) else ""
        specs = {}
        for line in infobox_lines(box):
            key, _, value = line.partition(": ")
            if key in SPECS and value:
                specs.setdefault(SPECS[key], value)
        entry = {"label": label, "code": code_of(label, car), "years": years_of(label) or built(specs),
                 "photo": photo if photo in credits else "", "specs": specs}
        if label:
            generations.setdefault(label, entry)
        elif not heading and lead is None:
            lead = entry
    listed = [g for g in generations.values() if g["photo"]]
    if len(listed) < 2:
        listed = [lead or listed[0]]
    record = {"id": slug(car), "brand": brand, "name": short_name(car, brand), "title": car, "url": page["url"],
              "about": summary(soup), "generations": listed}
    if title in india.PAGES and india.path_for(india.PAGES[title]).exists():
        facts = india.read(india.PAGES[title])
        if facts.get("low") and facts["status"] != "PreSale":
            known = [n for n, g in enumerate(listed) if g["code"] == KNOWN_OLDER.get(title)]
            facts["generation"] = known[0] if known else sold_generation(listed, facts)
            record["india"] = facts
    return record


def main():
    credits = json.loads(CREDITS.read_text())
    records = [build(brand, title, credits) for brand, title in CARS]
    used = {g["photo"] for r in records for g in r["generations"]}
    data = {"cars": records, "credits": {k: v for k, v in credits.items() if k in used}}
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    selling = [r["india"] for r in records if "india" in r]
    print(len(records), "cars,", sum(len(r["generations"]) for r in records), "generations,", len(selling), "with India data")
    for key in ("power", "torque", "engine", "seats", "boot", "variants", "equipment"):
        print(f"  {key}: {sum(bool(s.get(key)) for s in selling)}")
    print("  India sells an older one:", [(r["name"], r["generations"][r["india"]["generation"]]["code"] or r["generations"][r["india"]["generation"]]["years"])
                                          for r in records if "india" in r and r["india"]["generation"] < len(r["generations"]) - 1])
    print("  no photo:", [r["title"] for r in records if not r["generations"][-1]["photo"]])


if __name__ == "__main__":
    main()
