"""india.py: facts about the version sold in India: price, power, boot, seats, variants.

Source: one model page per car on Autocar India, saved in data/india/ with the date it was read.
Only facts are kept, and every figure shown in the app links back to its page.
Delete data/india/ to refresh. Cars missing from this list have no Indian version here.
"""

import datetime
import html as htmllib
import json
import re
import time
from pathlib import Path

import requests

FOLDER = Path("data/india")
SITE = "https://www.autocarindia.com/cars/"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; car-rag-learning-project/0.1)"}

PAGES = {     # Wikipedia article -> Autocar India page
    "BMW 3 Series (G20)": "bmw/3-series-lwb", "BMW 5 Series (G60)": "bmw/5-series-lwb",
    "BMW 7 Series (G70)": "bmw/7-series", "BMW X1 (U11)": "bmw/x1", "BMW X3 (G45)": "bmw/x3",
    "BMW X5 (G05)": "bmw/x5", "BMW X6": "bmw/x6", "BMW X7": "bmw/x7", "BMW M2": "bmw/m2-coupe",
    "BMW M4": "bmw/m4-coupe", "BMW M5": "bmw/m5", "BMW XM": "bmw/xm", "BMW iX": "bmw/ix",
    "Mercedes-Benz C-Class (W206)": "mercedes-benz/c-class", "Mercedes-Benz E-Class (W214)": "mercedes-benz/e-class",
    "Mercedes-Benz S-Class (W223)": "mercedes-benz/s-class", "Mercedes-Benz GLA": "mercedes-benz/gla",
    "Mercedes-Benz GLC": "mercedes-benz/glc", "Mercedes-Benz GLE": "mercedes-benz/gle",
    "Mercedes-Benz GLS": "mercedes-benz/gls", "Mercedes-Benz G-Class": "mercedes-benz/g-class",
    "Mercedes-AMG GT": "mercedes-benz/amg-gt", "Mercedes-Benz EQS": "mercedes-benz/eqs",
    "Audi A4": "audi/a4", "Audi A6": "audi/a6", "Audi Q3": "audi/q3", "Audi Q5": "audi/q5",
    "Audi Q7": "audi/q7", "Audi Q8": "audi/q8",
    "Porsche 911 (992)": "porsche/911", "Porsche Cayenne": "porsche/cayenne", "Porsche Macan": "porsche/macan",
    "Porsche Panamera": "porsche/panamera", "Porsche Taycan": "porsche/taycan",
    "Land Rover Defender (L663)": "land-rover/defender", "Range Rover (L460)": "land-rover/range-rover",
    "Range Rover Sport": "land-rover/range-rover-sport", "Range Rover Velar": "land-rover/range-rover-velar",
    "Range Rover Evoque": "land-rover/range-rover-evoque", "Land Rover Discovery": "land-rover/discovery",
    "Land Rover Discovery Sport": "land-rover/discovery-sport",
    "Volvo XC60": "volvo/xc60", "Volvo XC90": "volvo/xc90", "Volvo EX30": "volvo/ex30",
    "Lexus ES": "lexus/es", "Lexus NX": "lexus/nx", "Lexus LX": "lexus/lx", "Lexus LM": "lexus/lm",
    "Mini Countryman": "mini/countryman", "Lamborghini Urus": "lamborghini/urus",
    "Lamborghini Temerario": "lamborghini/temerario", "Lamborghini Revuelto": "lamborghini/revuelto",
    "Ferrari 296": "ferrari/296-gtb", "Ferrari Purosangue": "ferrari/purosangue",
    "Ferrari 12Cilindri": "ferrari/12cilindri", "Aston Martin Vantage (2018)": "aston-martin/vantage",
    "Aston Martin DB12": "aston-martin/db12", "Aston Martin DBX": "aston-martin/dbx",
    "McLaren Artura": "mclaren/artura", "Maserati Grecale": "maserati/grecale",
    "Bentley Bentayga": "bentley/bentayga", "Rolls-Royce Cullinan": "rolls-royce/cullinan",
    "Rolls-Royce Ghost": "rolls-royce/ghost", "Rolls-Royce Spectre": "rolls-royce/spectre",
    "Volkswagen Golf Mk8": "volkswagen/golf", "Škoda Octavia": "skoda/octavia-rs",
    "Toyota Alphard": "toyota/vellfire", "Toyota Land Cruiser": "toyota/land-cruiser",
    "Tesla Model Y": "tesla/model-y", "BYD Seal": "byd/seal", "BYD Sealion 7": "byd/sealion-7",
    "Kia EV6": "kia/ev6", "Kia EV9": "kia/ev9", "Hyundai Ioniq 5": "hyundai/ioniq-5",
    "Jeep Wrangler": "jeep/wrangler", "Jeep Grand Cherokee": "jeep/grand-cherokee", "MG Cyberster": "mg/cyberster",
}
LABELS = {"Engine": "engine", "Fuel": "fuel", "Transmission": "gearbox", "Seating": "seats", "Power": "power",
          "Max Torque": "torque", "Airbags": "airbags", "Range": "range", "Battery": "battery",
          "Battery Capacity": "battery"}
MORE = {"0 to 100 km/h": "0-100kph", "Length": "Length", "Width": "Width", "Height": "Height", "Wheelbase": "Wheelbase",
        "Ground clearance": "Ground Clearance", "Weight": "Kerb Weight", "Fuel tank": "Fuel Tank Capacity",
        "Fuel economy": "Mileage", "Sunroof": "Sunroof", "Drive": "Drive Layout"}


def path_for(slug):
    return FOLDER / (slug.replace("/", "_") + ".json")


def flatten(page):
    """Page -> list of its visible bits of text, in order."""
    page = re.sub(r"<script.*?</script>|<style.*?</style>", " ", page, flags=re.S)
    bits = (re.sub(r"\s+", " ", htmllib.unescape(b)).strip() for b in re.split(r"<[^>]+>", page))
    return [b for b in bits if b]


def unescape(page):
    """The page carries its data as JSON inside a string. Undo the inner quoting."""
    return page.replace('\\\\"', "'").replace('\\"', '"')


def sheet(page):
    """The page's specification table, as {"Boot Capacity": "630 litres", ...}."""
    found = {}
    for name, value in re.findall(r'"display_name":"([^"]+)","type":"[^"]*","value":"([^"]+)"', page):
        if value.strip() not in ("-", "NA", "N/A", "null", "0"):
            found.setdefault(name.strip(), htmllib.unescape(value.strip()))
    return found


def read(slug):
    """Pull the facts out of one saved page. Anything not found is left out, never guessed."""
    saved = json.loads(path_for(slug).read_text())
    page, bits = unescape(saved["html"]), flatten(saved["html"])
    facts = {"source": SITE + slug, "checked": saved["checked"], "variants": []}
    status = re.search(r"schema\.org/(PreSale|InStock|Discontinued|OutOfStock|SoldOut)", page)
    facts["status"] = status[1] if status else ""

    # Ex-showroom only. The page's headline price is sometimes the on-road one.
    for key, field in (("low", "ex_showroom_min_price"), ("high", "ex_showroom_max_price")):
        m = re.search(rf'"{field}":"?([\d.]+)', page)
        if m and float(m[1]) > 0:
            facts[key] = round(float(m[1]) / 1e5, 2)

    start = page.find('"variant_list":[')
    if start > 0:
        try:
            variants, _ = json.JSONDecoder().raw_decode(page[start + len('"variant_list":'):])
        except ValueError:
            variants = []
        for v in variants:
            price = v.get("price") or {}
            name = v.get("variant_name") or v.get("name") or v.get("display_name") or v.get("title")
            if name and price.get("ex_showroom_price"):
                facts["variants"].append({"name": str(name), "lakh": round(float(price["ex_showroom_price"]) / 1e5, 2),
                                          "road": round(float(price.get("on_road_price") or 0) / 1e5, 2) or None})
        facts["variants"].sort(key=lambda v: v["lakh"])

    specs = sheet(page)
    start = next((i for i, b in enumerate(bits) if b.endswith("Specifications") and "Power" in bits[i:i + 16]), None)
    if start is not None:
        for label, value in zip(bits[start + 1:start + 26], bits[start + 2:start + 27]):
            if label in LABELS and LABELS[label] not in facts:
                facts[LABELS[label]] = value

    boot = re.match(r"([\d,]{2,5})\s*(?:litres?|L\b)?", specs.get("Boot Capacity", ""), re.I)
    if boot:
        litres = int(boot[1].replace(",", ""))
        if 40 <= litres <= 900:              # above that, it's measured with the seats folded
            facts["boot"] = litres
    facts["more"] = {label: specs[key] for label, key in MORE.items() if key in specs}

    start = next((i for i, b in enumerate(bits) if b == "Highlights" and "Safety" in bits[i:i + 4]), None)
    if start is not None:
        pairs = zip(bits[start + 1:start + 15:2], bits[start + 2:start + 16:2])
        facts["equipment"] = [v for k, v in pairs if k in
                              ("Safety", "Comfort", "Entertainment", "Exterior", "Interior", "Technology", "Performance")]
    return facts


def main():
    FOLDER.mkdir(parents=True, exist_ok=True)
    for slug in PAGES.values():
        if path_for(slug).exists():
            continue
        reply = requests.get(SITE + slug, headers=HEADERS, timeout=30)
        if reply.ok:
            path_for(slug).write_text(json.dumps({"checked": datetime.date.today().isoformat(), "html": reply.text}))
        else:
            print("FAILED", slug, reply.status_code, flush=True)
        time.sleep(0.7)                      # one page at a time, unhurried
    print("saved", len(list(FOLDER.glob("*.json"))), "of", len(PAGES))


if __name__ == "__main__":
    main()
