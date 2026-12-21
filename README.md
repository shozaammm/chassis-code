# Chassis Code

Search 92 premium cars and get answers from the right generation.

**Try it: https://shozaammm.github.io/chassis-code/**

The Mercedes C 63 S had a V8 as a W205 and a four-cylinder hybrid as a W206. Same badge, different car. A plain search mixes them up. This one labels every passage with the generation it describes, and shows you that label with every result.

It's the search half of a RAG (retrieval-augmented generation) system. It finds and cites the right passage; it doesn't write answers yet.

## How it works

```
Wikipedia pages ─ fetch.py ─ chunker.py ─ embed.py ─ ingest.py ─ Postgres + pgvector
                                                                   │
                       on your machine: page ─ api.py ─ retrieve.py┤
                       on GitHub Pages: page ─ worker.js ─ files from export.py
```

Each question runs through keyword search (BM25) and meaning search (bge-small embeddings). The two rankings are merged with reciprocal rank fusion, and passages matching a chassis code in the question go first.

GitHub Pages can't run Python, so the live site runs the same steps in the browser.

[HOW_IT_WORKS.md](HOW_IT_WORKS.md) explains every file in plain language.

## Results

Ten questions with known answers. A result counts only if it has the right car, the right generation and the fact itself.

| Method | In the top 5 | Ranked first |
|---|---|---|
| Keyword only | 9 / 10 | 5 / 10 |
| Meaning only | 10 / 10 | 6 / 10 |
| Both | 10 / 10 | 8 / 10 |

These questions were written while looking at the source text, so they're on the easy side. A harder set is next. On 16 questions, the browser and Python versions gave the same first result every time.

## Run it

You need Python 3.12 and Postgres 18 with pgvector.

```sh
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
createdb carexpert
.venv/bin/python fetch.py          # download the pages (slow: it respects Wikipedia's limits)
.venv/bin/python ingest.py         # cut, embed and store
.venv/bin/python check_chunks.py   # is anything missing?
.venv/bin/python test_search.py    # is search finding the right things?
.venv/bin/uvicorn api:app          # http://localhost:8000
.venv/bin/python export.py         # refresh the files the live site uses
```

## Known limits

- It always returns the nearest passages, even when the answer isn't in the data.
- Broad buying questions ("SUV with seven seats") are weak. They need a table of facts, not text search.
- It has no Indian prices or availability yet.

## Credits

Car text is from Wikipedia contributors, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `docs/data/` contains that text cut into passages, under the same licence, and every passage links to the page version it came from. The embedding model is [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) (MIT).
