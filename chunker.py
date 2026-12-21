"""chunker.py: saved Wikipedia pages -> chunks, each labelled with car AND generation.

"BMW M3" is six different cars. If a chunk just says "it revs to 8,300 rpm", the AI can
pin that on the wrong one. So every chunk opens with its label:
    BMW M3 | E90/E92/E93 generation (2007-2013) | Engine
"""

import json
import re
from pathlib import Path

from bs4 import BeautifulSoup

FOLDER = Path("data/wiki")
# The embedding model reads 512 tokens and silently ignores the rest. Numbers and units
# use up tokens faster than prose, so spec boxes and tables get a smaller limit.
MAX_CHARS = {"text": 1600, "specs": 900, "table": 900}
SKIP = {"references", "external links", "see also", "notes", "further reading",
        "bibliography", "gallery", "footnotes", "sources", "citations"}
SKIP_TABLES = re.compile(r"sales|production (volumes|numbers|figures)|motorsport|racing|results|awards", re.I)
# A main heading that names a generation: "E46 generation (2000-2006)", "Second generation", "C8 (2018)"
GENERATION = re.compile(r"^(?!drivetrain|engine|production|sales).*(?:generation|\b(19|20)\d\d\b|\bMk ?\d|\([A-Z]{1,3}\d{1,3}\b|\(\d{3}\.\d\))|"
                        r"^(?![VWI]\d{1,2}\b)[A-Z]{1,2}\d{1,3}\b", re.I)
# Some pages put generations one level down: "Road cars > 996 GT3"
SUB_GENERATION = re.compile(r"generation|^9\d\d(\.\d)? ", re.I)


def tidy(text):
    text = re.sub(r"\[\s*(\d+|[a-z]|citation needed|note \d+)\s*\]", "", text)
    text = re.sub(r"\s+", " ", text.replace("\xa0", " "))
    return re.sub(r"(\()\s+|\s+([,.;:)])", lambda m: m[1] or m[2], text).strip()


def table_rows(table):
    """Read a table into a full grid, copying merged cells into every square they cover."""
    grid = {}
    trs = [tr for tr in table.find_all("tr") if tr.find_parent("table") is table]
    for r, tr in enumerate(trs):
        c = 0
        for cell in tr.find_all(["th", "td"], recursive=False):
            while (r, c) in grid:
                c += 1
            def span(name):
                digits = re.match(r"\d+", str(cell.get(name, "1")))
                return min(int(digits[0]) if digits else 1, 40) or 1
            value = (tidy(cell.get_text(" ")), cell.name == "th")
            for dr in range(min(span("rowspan"), len(trs) - r)):
                for dc in range(span("colspan")):
                    grid[(r + dr, c + dc)] = value
            c += span("colspan")
    width = max((c for _, c in grid), default=-1) + 1
    return [[grid.get((r, c), ("", False)) for c in range(width)] for r in range(len(trs))]


def infobox_lines(table):
    """'Engine: 3.2 L S54 I6' - one line per row of the spec box."""
    lines = []
    for br in table.find_all("br"):
        br.replace_with(", ")
    for li in table.find_all("li"):
        li.append(", ")                                # list items become "a, b, c"
    for tr in table.find_all("tr"):
        th, td = tr.find("th"), tr.find("td")
        if th and td:
            value = re.sub(r"\(\s+", "(", tidy(td.get_text(" ")))
            value = re.sub(r"\s*,(\s*,)+", ",", value)            # "a, , b" -> "a, b"
            value = re.sub(r"\(\s*,\s*", "(", value)              # "(, b" -> "(b"
            value = re.sub(r"\s*,\s*\)", ")", value)              # "b, )" -> "b)"
            value = re.sub(r":\s*,\s*", ": ", value).strip(" ,")
            lines.append(f"{tidy(th.get_text(' '))}: {value}")
    return lines


def table_lines(table):
    """Turn each row into a sentence that carries its column names along with it."""
    rows = [r for r in table_rows(table) if any(v for v, _ in r)]
    # Drop banner rows: one title stretched across every column says nothing per cell.
    rows = [r for r in rows if len(r) == 1 or len({v for v, _ in r}) > 1]
    if len(rows) < 2:
        return []
    heads = 1
    while heads < len(rows) - 1 and heads < 3 and all(is_th for _, is_th in rows[heads]):
        heads += 1
    names = []
    for c in range(len(rows[0])):
        parts = []
        for r in rows[:heads]:
            if r[c][0] and r[c][0] not in parts:
                parts.append(r[c][0])
        names.append(" ".join(parts))
    lines = []
    for row in rows[heads:]:
        cells = []
        for name, (value, _) in zip(names, row):
            if value and value not in ("-", "—", "–"):
                pair = f"{name}: {value}" if name and name != value else value
                if pair not in cells:
                    cells.append(pair)
        if cells:
            lines.append("; ".join(cells))
    return lines


def read_page(page):
    """Walk down the page in reading order, yielding (h2, deeper heading, kind, lines)."""
    soup = BeautifulSoup(page["html"], "html.parser")
    for junk in soup.select("style, script, sup.reference, .navbox, .hatnote, .reflist, .mw-editsection,"
                            " .thumbcaption, figure, .sidebar, .metadata, .noprint, .gallery, .toc"):
        junk.decompose()
    h2, sub = "", {}
    for el in soup.find_all(["h2", "h3", "h4", "h5", "p", "ul", "ol", "dl", "table"]):
        if el.find_parent(["table", "ul", "ol", "dl"]):
            continue                                  # already read as part of its parent
        if el.name == "h2":
            h2, sub = tidy(el.get_text()), {}
        elif el.name in ("h3", "h4", "h5"):
            level = int(el.name[1])
            sub = {k: v for k, v in sub.items() if k < level} | {level: tidy(el.get_text())}
        else:
            if h2.lower() in SKIP:
                continue
            heading = " > ".join(sub[k] for k in sorted(sub))
            if el.name == "table":
                if "infobox" in (el.get("class") or []):
                    yield h2, heading, "specs", infobox_lines(el)
                elif not SKIP_TABLES.search(h2 + " " + heading + " " + tidy(el.get_text(" "))[:80]):
                    yield h2, heading, "table", table_lines(el)
            elif el.name == "p":
                yield h2, heading, "text", [tidy(el.get_text())]
            else:
                yield h2, heading, "text", ["- " + tidy(li.get_text(" "))
                                            for li in el.find_all(["li", "dt", "dd"], recursive=False)]


def pack(lines, limit):
    """Group lines into pieces under the limit, cutting long ones between sentences."""
    small = []
    for line in lines:
        if len(line) <= limit:
            small.append(line)
        else:
            buffer = ""
            for bit in re.split(r"(?<=[.;]) ", line):
                if buffer and len(buffer) + len(bit) > limit:
                    small.append(buffer.strip())
                    buffer = ""
                while len(bit) > limit:            # one giant run with no full stop
                    small.append(bit[:limit])
                    bit = bit[limit:]
                buffer += bit + " "
            small.append(buffer.strip())
    pieces, current = [], []
    for line in small:
        if current and sum(map(len, current)) + len(line) > limit:
            pieces.append("\n".join(current))
            current = []
        current.append(line)
    return pieces + (["\n".join(current)] if current else [])


def chunk_page(page):
    # First gather everything under the same heading, then cut it to size.
    groups = {}
    for h2, heading, kind, lines in read_page(page):
        # Skip stray footnotes and lead-ins ("*With optional package", "Engines available:"):
        # they match searches but tell the reader nothing.
        lines = [x for x in lines if len(x) > 2 and not x.startswith("*")
                 and not (kind == "text" and len(x) < 90 and x.endswith(":"))]
        if lines:
            groups.setdefault((h2, heading, kind), []).extend(lines)
    chunks = []
    for (h2, heading, kind), lines in groups.items():
        is_generation = bool(GENERATION.search(h2))
        generation = h2 if is_generation else next(
            (h for h in heading.split(" > ") if SUB_GENERATION.search(h)), "")
        section = " > ".join(x for x in (("" if is_generation else h2), heading) if x) or "Overview"
        label = " | ".join(x for x in (page["title"], generation, section) if x)
        if kind != "text":
            label += " | " + ("Specifications" if kind == "specs" else "Data table")
        pieces = pack(lines, MAX_CHARS[kind])
        for part, piece in enumerate(pieces, start=1):
            chunks.append({"brand": page["brand"], "car": page["title"], "generation": generation,
                           "section": section, "kind": kind, "part": part, "parts": len(pieces),
                           "url": page["url"], "revid": page["revid"], "text": label + "\n" + piece})
    return chunks


def build_chunks():
    chunks = []
    for path in sorted(FOLDER.glob("*.json")):
        chunks += chunk_page(json.loads(path.read_text()))
    return chunks
