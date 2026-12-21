# Chassis Code

Look up, compare and ask about 92 premium cars, with the right generation every time.

**Try it: https://shozaammm.github.io/chassis-code/**

The Mercedes C 63 S had a V8 as a W205 and a four-cylinder hybrid as a W206. Same badge, different car. A plain search mixes them up. This one labels every passage with the generation it describes, and shows you that label with every result.

What you can do:

- **Look up a car:** photo, India price for every version, power, boot space, dimensions, and all its generations.
- **Compare up to three** side by side.
- **Describe the car you want**, like "7-seat SUV under 1.5 crore", and get a shortlist that shows how it read you.
- **Ask a question** and get the closest line from the source, quoted word for word, with the full passage under it.
- **Work out a monthly payment** and see close rivals on every car sold in India.

The question part is the search half of a RAG (retrieval-augmented generation) system. It finds and cites the right passage; it doesn't write answers yet.

## How it works

```
Wikipedia pages ─ fetch.py ─ chunker.py ─ embed.py ─ ingest.py ─ Postgres + pgvector
                                                                   │
                       on your machine: page ─ api.py ─ retrieve.py┤
                       on GitHub Pages: page ─ worker.js ─ files from export.py
```

The car pages read `docs/data/cars.json`, which `catalogue.py` builds from Wikipedia, `photos.py` and `india.py`.

Each question runs through keyword search (BM25) and meaning search (bge-small embeddings). The two rankings are merged with reciprocal rank fusion, and passages matching a chassis code in the question go first.

GitHub Pages can't run Python, so the live site runs the same steps in the browser.

[HOW_IT_WORKS.md](HOW_IT_WORKS.md) explains every file in plain language.

## Results

Forty questions with known answers. A result counts only if it has the right car, the right generation and the fact itself.

| Method | In the top 5 |
|---|---|
| Exact words only | 34 of 40 |
| Meaning only | 33 of 40 |
| **Both together** | **39 of 40** |

- The right passage comes first 26 times out of 40. The quoted line holds the fact 24 times out of 40.
- Tried and left out: a cross-encoder reranker and a car-name boost. Neither beat the plain version on the 15 questions kept aside for checking.
- The questions were written alongside the search, not collected from real users.
- `node test_advisor.mjs` checks that 13 buying questions and these 40 fact questions each go to the right place.

## Run it

You need Python 3.12 and Postgres 18 with pgvector.

```sh
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
createdb carexpert
.venv/bin/python fetch.py          # download the pages (slow: it respects Wikipedia's limits)
.venv/bin/python photos.py         # download credited photos (slow, same reason)
.venv/bin/python india.py          # read India prices and specs
.venv/bin/python catalogue.py      # build the car pages' data
.venv/bin/python ingest.py         # cut, embed and store
.venv/bin/python check_chunks.py   # is anything missing?
.venv/bin/python test_search.py    # is search finding the right things?
.venv/bin/uvicorn api:app          # http://localhost:8000
.venv/bin/python export.py         # refresh the files the live site uses
```

## Known limits

- It always returns the nearest passages, even when the answer isn't in the data.
- Broad buying questions ("SUV with seven seats") are weak in the question search. Use the filters on the Cars page.
- India prices are a snapshot, dated on each page. 15 of the 92 cars have none, and 19 of the 77 priced cars have no usable boot figure.
- Optional extras aren't covered: no source here lists them as data.

## Credits

India prices and specifications are facts read from [Autocar India](https://www.autocarindia.com/cars), linked on each car page. Photos are from Wikimedia Commons; each shows its photographer and licence.

Car text is from Wikipedia contributors, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `docs/data/` contains that text cut into passages, under the same licence, and every passage links to the page version it came from. The embedding model is [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) (MIT).
