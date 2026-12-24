// worker.js: the search engine, running in the visitor's browser.
// Same steps and same numbers as retrieve.py. It lives in a worker (a second thread),
// so the page never freezes while it thinks.

const POOL = 40, RRF = 60, SIZE = 384;
const OFF_TOPIC = 0.58;                             // best meaning score below this: not about these cars
const K1 = 1.5, B = 0.75, EPSILON = 0.25;          // the defaults of Python's rank_bm25
const STOP = new Set(("a an the is are was were of in on for to and or with what which who how does do did " +
  "it its this that my me i you can should would has have at by from be as about").split(" "));

let rows, index, vectors, lengths, model, bestMeaning = 1;

const words = (text) => {
  text = text.toLowerCase();
  const found = text.match(/[\p{L}\p{N}]+/gu) || [];
  for (const m of text.matchAll(/\b([a-z]{1,3})[ -](\d{1,3}[a-z]?)\b/g)) found.push(m[1] + m[2]);
  return found.filter((w) => !STOP.has(w));
};
const codes = (text) => text.toLowerCase().match(/\b([a-z]{1,2}\d{2,3}|99\d)\b/g) || [];

function label(row) {
  const parts = [row.car, row.generation, row.section].filter(Boolean);
  if (row.kind !== "text") parts.push(row.kind === "specs" ? "Specifications" : "Data table");
  return parts.join(" | ");
}

// Keyword index: for each word, which passages contain it and how often.
function buildIndex() {
  const where = new Map(), length = new Float64Array(rows.length);
  rows.forEach((row, i) => {
    const count = new Map(), list = words(label(row) + "\n" + row.text);
    length[i] = list.length;
    for (const w of list) count.set(w, (count.get(w) || 0) + 1);
    for (const [w, n] of count) where.has(w) ? where.get(w).push([i, n]) : where.set(w, [[i, n]]);
  });
  // Rare words are worth more: "M139" says much more about a passage than "engine".
  const worth = new Map(), common = [];
  let total = 0;
  for (const [w, list] of where) {
    const value = Math.log(rows.length - list.length + 0.5) - Math.log(list.length + 0.5);
    worth.set(w, value);
    total += value;
    if (value < 0) common.push(w);
  }
  for (const w of common) worth.set(w, EPSILON * total / where.size);
  index = { where, worth, length, average: length.reduce((a, b) => a + b, 0) / rows.length };
}

const best = (scores, keep) => Array.from(scores.keys()).filter((i) => keep(scores[i]))
  .sort((a, b) => scores[b] - scores[a] || a - b).slice(0, POOL);

function byKeyword(question) {
  const scores = new Float64Array(rows.length);
  for (const w of words(question)) {
    for (const [i, n] of index.where.get(w) || []) {
      scores[i] += index.worth.get(w) * n * (K1 + 1) / (n + K1 * (1 - B + B * index.length[i] / index.average));
    }
  }
  return best(scores, (s) => s > 0);
}

async function byMeaning(question) {
  const { data } = await model(question, { pooling: "cls", normalize: true });
  const scores = new Float64Array(rows.length);
  for (let i = 0, at = 0; i < rows.length; i++) {
    let sum = 0;
    for (let d = 0; d < SIZE; d++) sum += data[d] * vectors[at++];
    scores[i] = sum / lengths[i];
  }
  const found = best(scores, () => true);
  bestMeaning = scores[found[0]];
  return found;
}

async function search(question, top = 6) {
  const start = performance.now();
  const keyword = byKeyword(question), meaning = model ? await byMeaning(question) : [];
  const points = new Map();
  for (const ranking of [keyword, meaning]) {
    ranking.forEach((i, place) => points.set(i, (points.get(i) || 0) + 1 / (RRF + place + 1)));
  }
  const asked = new Set(codes(question)), wanted = (i) => rows[i].codes.some((c) => asked.has(c));
  const ids = [...points.keys()].sort((a, b) => wanted(b) - wanted(a) || points.get(b) - points.get(a));
  const rank = (list, i) => list.indexOf(i) + 1 || null;
  return {
    ms: Math.round(performance.now() - start), complete: !!model, onTopic: !model || bestMeaning >= OFF_TOPIC,
    results: ids.slice(0, top).map((i) => ({ ...rows[i], keyword_rank: rank(keyword, i), meaning_rank: rank(meaning, i) })),
  };
}

// Cut a passage into sentences, or a table into its rows.
function linesOf(hit) {
  let body = hit.text.split("\n");
  if (hit.kind === "text") body = body.flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z"“])/)).map((s) => s.replace(/^[- ]+|[- ]+$/g, ""));
  return body.filter((s) => s.length > 25);
}

// The one line, from the top passages, that best fits the question. Quoted, never rewritten.
async function closestLine(question, hits) {
  const lines = hits.slice(0, 3).flatMap((hit, place) => linesOf(hit).map((line) => ({ place, line })));
  if (!lines.length) return null;
  const { data: asked } = await model(question, { pooling: "cls", normalize: true });
  const worth = new Map([...new Set(words(question))].map((w) => [w, Math.max(index.worth.get(w) ?? 8, 0)]));
  const total = [...worth.values()].reduce((a, b) => a + b, 0) || 1;
  let top = -1, winner = null;
  for (let at = 0; at < lines.length; at += 8) {
    const batch = lines.slice(at, at + 8);
    const { data } = await model(batch.map(({ place, line }) => `${hits[place].car}: ${line}`.slice(0, 600)), { pooling: "cls", normalize: true });
    batch.forEach((item, n) => {
      let score = 0;
      for (let d = 0; d < SIZE; d++) score += data[n * SIZE + d] * asked[d];
      for (const w of new Set(words(item.line))) score += 0.2 * (worth.get(w) || 0) / total;
      if (score > top) { top = score; winner = item; }
    });
  }
  return winner;
}

const get = async (path) => {
  const reply = await fetch(path);
  if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
  return reply;
};

const ready = (async () => {
  const [data, bytes] = await Promise.all([get("data/chunks.json").then((r) => r.json()), get("data/vectors.bin").then((r) => r.arrayBuffer())]);
  rows = data.chunks.map(([page, generation, section, kind, text]) => {
    const own = codes(generation);
    return { ...data.pages[page], generation, section, kind, text, codes: own.length ? own : codes(data.pages[page].car) };
  });
  vectors = new Int8Array(bytes);
  lengths = Float64Array.from(rows, (_, i) => Math.hypot(...vectors.subarray(i * SIZE, (i + 1) * SIZE)));
  buildIndex();
})();

// The language model is about 34 MB, so it only downloads once somebody searches.
let loading;
const loadModel = () => loading ||= (async () => {
  const { pipeline } = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2");
  model = await pipeline("feature-extraction", "Xenova/bge-small-en-v1.5", { dtype: "q8", device: "wasm" });
})();

let latest = 0;
async function addLine(id, question, reply) {
  if (id !== latest || !reply.onTopic) return;
  const line = await closestLine(question, reply.results);
  if (id === latest) postMessage({ id, ...reply, line });
}
onmessage = async ({ data: { id, question, top = 6 } }) => {
  latest = id;
  try {
    await ready;
    const quick = await search(question, top);
    postMessage({ id, ...quick });
    if (model) return void await addLine(id, question, quick);
  } catch (error) {
    postMessage({ id, error: String(error) });
    return;
  }
  try {
    await loadModel();
    if (id !== latest) return;
    const full = await search(question, top);
    postMessage({ id, ...full });
    await addLine(id, question, full);
  } catch (error) {
    loading = null;                                  // let the next search try again
    postMessage({ id, modelFailed: String(error) });
  }
};
