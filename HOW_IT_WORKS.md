# How everything here works

Read this with the code open beside it. Each part says what the file does, why it's built that way, and what to try.

## The whole thing in one minute

Think of a race team.

| Race team | This project |
|---|---|
| Collect data from every session | `fetch.py` downloads the pages |
| Cut the laps into corners and label them | `chunker.py` cuts pages into labelled pieces |
| Turn "feels loose in turn 3" into numbers | `embed.py` turns text into numbers |
| File it all in the garage | `ingest.py` stores it in Postgres |
| Engineer finds the right trace when asked | `retrieve.py` searches |
| Radio between driver and engineer | `api.py` carries the question and the answer |
| The steering wheel display | `docs/` is the page people see |

There are two halves. **Preparation** runs once, on your machine, and can be slow. **Answering** runs on every question and has to be fast. Do the heavy work in the garage, not during the pit stop.

---

## Half 1: preparation

### `cars.py`: the list
Brand and Wikipedia page for each car. No logic, so changing the car list never risks breaking the code.

### `fetch.py`: download
Asks Wikipedia for each page and saves it in `data/wiki/`.

- **Why save copies?** If a page changed between two test runs, you couldn't tell whether your code or the page moved the score.
- **Why keep the `revid`?** It's the exact version of the page, so a citation still points at the same text years later.
- **Why one at a time?** Wikipedia replies `429` ("too many requests") if you rush, and says how long to wait. The first version ignored that and got stuck. Now it waits.

### `chunker.py`: cut and label
The most important file. Search can only be as good as the pieces it searches.

1. `read_page` walks down the page and remembers which heading it's under.
2. `infobox_lines` and `table_lines` turn tables into lines like `Model: C 63 S; Power: 375 kW`. A bare `375 kW` means nothing once it's cut away from its column title.
3. `chunk_page` puts a label on top of every piece:
   `BMW M3 | E46 generation (2000–2006) | Engine`
4. `pack` keeps each piece under a size limit.

- **Why cut by section, not every 1,000 characters?** Fixed cuts split a thought in half. Sections are already complete thoughts.
- **Why the generation label?** Every generation is a different car sharing one name. Without the label, "it has a V8" could belong to any of them.
- **Why a size limit?** The embedding model reads 512 tokens (word pieces) and silently ignores the rest. When this was measured, 248 pieces were too long, mostly tables, because numbers use more tokens. So tables get a smaller limit.

### `embed.py`: text into numbers
A small free model turns each piece into 384 numbers, called an **embedding**. Pieces with similar meaning get similar numbers.

Picture a map where cars are placed by character. A 911 GT3 sits near a Huracán and far from an Alphard. An embedding is a position on a map like that, with 384 directions instead of 2.

Results are cached, so re-running only computes pieces that changed.

### `schema.sql`, `db.py` and `ingest.py`: store
- `schema.sql` is the table's design: one row per piece, a column per label, plus `embedding vector(384)`. That column type comes from **pgvector**, an add-on that lets Postgres compare embeddings.
- `db.py` is the only file that knows the database's address. The `pool` keeps connections open, because reconnecting for every search wastes time.
- `ingest.py` runs the chain: cut, embed, store. If anything fails midway, the old data stays untouched.

### `check_chunks.py`: did anything go missing?
Checks that every car arrived, that the M3 has all six generations, that numbers survived cleaning. If a page silently fails to load, nothing crashes. Search just gets worse and you never learn why. This file caught a real bug where `2,630 mm` had become `2, 630 mm`.

### `photos.py`, `india.py` and `catalogue.py`: the car pages
Searching text is good for "what engine did it have?" and bad for "under ₹1 crore with a big boot". The second kind needs a **table of facts**. These three files build it.

- `photos.py` downloads each generation's photo from Wikimedia Commons, with the photographer's name and licence. Free to use doesn't mean free of credit.
- `india.py` reads price, power, boot and versions from one page per car on Autocar India. The page carries its data as JSON for its own use, which is far more reliable than reading the visible text. If a fact isn't there, it's left out. It never guesses.
- `catalogue.py` joins everything into one record per car.

**The trap:** India often sells the previous generation. The first version showed the new Audi Q7's photo beside the old Q7's price. The price page never says "4M", but it does give the car's length and wheelbase, so `sold_generation` compares those with each generation and picks the closest. That fixed five cars. The two Q7s are within 4 mm of each other, so that one is written in by hand, with the reason beside it.

---

## Half 2: answering

### `retrieve.py`: the search

**Keyword search (BM25).** Counts matching words, and rare words count for more. "M139" says a lot about a passage; "engine" says almost nothing. Great for codes, blind to meaning.

**Meaning search.** Turns the question into 384 numbers and finds the nearest pieces. Great for descriptions, shaky on codes.

**Merging (reciprocal rank fusion).** The two scores use different scales, like lap times and tyre temperatures, so you can't add them. Instead each piece gets points for its *position* in each list: `1 / (60 + place)`. Doing well in both beats winning one.

**Chassis codes first.** If the question names a code such as W205, pieces from that generation move to the front. This fixed W206 passages appearing under W205 questions.

**The closest line.** `closest_line()` cuts the top three passages into sentences and scores each one the same way: mostly meaning, plus a little for sharing rare words. The winner is quoted exactly, never rewritten, so it can be off target but it can't invent a fact.

**Off topic.** If even the best passage has a meaning score below 0.58, the page says the question doesn't look like it's about these cars. It caught 4 of 5 silly questions and wrongly refused none of the 40 real ones. A question about a car we don't cover can still slip past.

### `docs/advisor.js`: buying questions
"SUV under 80 lakh with a big boot" isn't written in any article, so searching text for it is the wrong tool. `readQuestion()` decides which kind of question it is. This is called **query routing**. A buying question becomes filters on the price table, like picking options on a configurator. Everything else goes to the search above.

It's plain rules, not AI, so the page can show exactly how it read you. **The trap:** the Audi Q8 starts at ₹1.1 crore, but its listed 640 hp belongs to a version costing far more. So when you sort by power or speed, cars whose top version is over your budget go to the back, with a note.

The same file finds rivals and works out the loan. `test_advisor.mjs` checks all of it.

### `test_search.py` and `tests_search.json`: is it any good?
Questions with known answers, scored for each method. This is an **eval**. Without it, "I improved the search" is a feeling. It's a stopwatch: change one thing, run the lap again.

The questions are in groups. `tune` ones you may look at while improving things. `check` ones are kept aside, because a change that only helps questions you've already seen is like a setup that only works on one corner. A second AI model for re-sorting results gained two first places on `tune` and none on `check`, so it was left out. **Being able to say what you tried and dropped is a strong interview answer.**

### `api.py`: the backend
A **backend** is a program that waits for requests and replies. An **API** is the list of requests it understands. This one has two:

- `/api/health`: are you there?
- `/api/search?q=...`: here's a question, send the results back.

It replies in **JSON**, plain text that both Python and JavaScript can read. It also hands out the web page itself.

---

## The page: `docs/`

| File | Job |
|---|---|
| `index.html` | What's on the page |
| `style.css` | How it looks |
| `advisor.js` | Buying questions, rivals and loan sums |
| `app.js` | Every screen: home, cars, one car, compare, answers, how it works |
| `worker.js` | The search engine for the live site |
| `data/` | The cars, from `catalogue.py`, and the search pieces, from `export.py` |
| `img/` | The photos |

### One page, many screens
There's a single HTML file. The part of the address after `#` says which screen to draw: `#/car/bmw-m5`, `#/compare/bmw-x5-g05,audi-q7`. When it changes, `show()` picks the matching function. That's why moving around is instant, and why every screen has a link you can share.

### Following one search
1. You press Search. If you typed a car's name or code, you go straight to its page. Otherwise it's treated as a question.
2. It asks: is the Python API here? On your machine, yes. On GitHub, no.
3. **With the API:** it calls `/api/search`, which runs `retrieve.py`, which asks Postgres.
   **Without it:** it passes the question to `worker.js`.
4. Either way it gets the same kind of list back, and `answers()` draws it.

`answers()` doesn't know which engine replied. That's a useful pattern: agree on the shape of the answer, and you can swap the engine without touching the car.

### Why is there a second engine?
GitHub Pages only hands out files. It can't run Python or a database. The choices were to rent a server, or to move the search into the visitor's browser.

- `export.py` packs everything into two files. Each embedding number shrinks from 4 bytes to 1, which makes that file four times smaller. On 16 test questions the first result never changed.
- `worker.js` repeats the steps in `retrieve.py`, in JavaScript.
- It's a **worker**, a second thread, so the page doesn't freeze while it searches.
- The language model is about 34 MB, so it loads only when someone searches. Exact-word results show first, then the full results replace them.

**The cost:** the search logic exists twice. Change `retrieve.py` and you must change `worker.js` too. A project with more data would need a real server.

### Design decisions
- **One typeface, two widths.** Archivo stretched wide for names, like the badge on a boot lid, and normal width for facts.
- **Motion only when it explains something.** The photo you click grows into the next page (the browser's View Transitions feature), bars grow to their value, and generations fade into each other. If someone's device asks for less motion, all of it is off.
- **Photos on black, names in a light serif.** Car makers present cars this way because it lets the car do the talking.
- **Yellow means one thing:** this is the match, or the best figure in a comparison. Used everywhere, it would mean nothing.
- **Price and key numbers first, details further down.** Most people want five facts before fifty.
- **"Not listed" instead of a blank or a guess,** and every price shows its source and date.

---

## Try these
Change one thing, then run `ingest.py` if you touched the chunker, and `test_search.py` either way.

1. In `retrieve.py`, delete the `if asked and method == "hybrid"` step. Search for the W205 C 63. What sneaks back in?
2. In `chunker.py`, take `generation` out of `label`. What happens to the test scores?
3. Add a car to `cars.py`, then run `fetch.py`, `ingest.py` and `export.py`.
4. Add a question you know the answer to in `tests_search.json`.

## Questions an interviewer might ask
Answer out loud first, then check above.

1. Why use two searches instead of one?
2. Why merge by position and not by score?
3. How do you know a change made the search better?
4. Why does every piece carry its generation?
5. What breaks if you have a million pieces instead of three thousand? *(The browser version: too much to download. Postgres would also need an index to stay fast.)*
6. What does it do when the answer isn't in the data? *(It still returns the nearest pieces. That's a known weakness.)*

## What's missing
It finds passages; it doesn't write answers. The next step gives the top passages to a language model with the instruction "answer only from these, and cite them". That's the G in RAG: retrieval, then **generation**.
