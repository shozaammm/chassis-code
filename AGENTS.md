# Notes for any AI assistant working on this repo

Owner: a beginner learning AI engineering. Explain changes in plain words with car analogies;
the owner makes the decisions, the assistant writes the code. How it all works: HOW_IT_WORKS.md.

## Rules that bite if forgotten
- `retrieve.py` (Python search) and `docs/worker.js` (in-browser search) implement the same ranking.
  Change one, change the other, then run `test_search.py`.
- After changing any file in `docs/`, bump the `?v=N` on its `<script>`/`<link>` in `docs/index.html`
  (and imports inside app.js), or visitors keep the old cached copy.
- Syntax-check browser modules by copying to a `.mjs` file first: `node --check docs/app.js` can pass wrongly.
- Live site = GitHub Pages from `main` `/docs`. Pushing to main publishes it.
- Commits use the GitHub noreply email. No `.env`, keys, employer names or work data in the repo.
- Search scores in README must come from a real `test_search.py` run.

## Tests
`.venv/bin/python test_search.py` (search quality on tests_search.json) and `node test_advisor.mjs` (buying questions).
Back end (optional, for api.py): Homebrew postgresql@18 with pgvector, `brew services start postgresql@18`.

## Open ideas (owner decides)
- Written, cited answers with an LLM (free Gemini key would work; see ~/car-spec-extractor/spec/llm.py for the pattern).
- 10 hard Mercedes questions with known answers, added to tests_search.json.
- Refresh India prices after the January 2027 price rises: delete data/india/, run india.py, export.py.
- The 2018 G-Class shows as "W463" from Wikipedia data; could relabel W463A.
