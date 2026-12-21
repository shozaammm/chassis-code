// app.js: the page. Takes a question, sends it to a search engine, draws the results.
// It uses the Python API when it's there (on your own machine) and worker.js otherwise.

const $ = (id) => document.getElementById(id);
const EXAMPLES = ["What engine is in the W206 C 63 S?", "E46 M3 vs E92 M3 engine", "Which AMG was the F1 safety car in 2019?", "911 with a hybrid engine"];
const SHORT = 700;          // characters shown before "Show the rest"

// Build an element. Text always goes in as text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

/* ---------- Labels ---------- */

const model = (car, brand) => car.replace(brand, "").replace(/^(Mercedes-|Range Rover(?= [A-Z]))/, "").replace(/\(.*?\)/g, "").trim() || car;

// The short code for the badge: "First generation (Typ 8U; 2011)" -> "8U"
function codeOf({ generation, car, brand }) {
  for (const text of [generation, car]) {
    // Tried in order: "B8 (Typ 8K)", then "Typ 8U", then "996 GT3" or "(992)", then "W205" or "E46", then "(95B; 2014)".
    const m = text.match(/^([BC]\d) \(/) || text.match(/\bType? (\w{2,3})\b/) || text.match(/(?:^|\()(9\d\d(?:\.\d)?)(?= GT|\))/)
      || (text === car ? text.match(/\(([A-Z]{1,2}\d{1,3})\b/) : text.match(/\b(?![VWI]\d{1,2}\b)([A-Z]{1,2}\d{1,3})\b/))
      || text.match(/\(((?!\d{4})[A-Z0-9]{2,3})\b[;/) ]/);
    if (m) return m[1];
  }
  return model(car, brand);
}
const yearsOf = (generation) => (generation.match(/\b(?:19|20)\d\d(?:\s?[–-]\s?(?:(?:19|20)\d\d|present))?/) || [""])[0];
const isGeneration = (g) => /generation|^[A-Z]{1,2}\d|^9\d\d|\bPhase\b/i.test(g) && !/concept|other /i.test(g);

/* ---------- Talking to a search engine ---------- */

const local = ["localhost", "127.0.0.1"].includes(location.hostname);
let worker, asked = 0, catalogue;

const apiReady = local && !new URLSearchParams(location.search).has("browser")
  ? fetch("api/health").then((r) => r.ok).catch(() => false) : Promise.resolve(false);

async function ask(question) {
  const id = ++asked;
  document.title = question + " | Chassis Code";
  document.body.classList.add("searched");
  $("status").textContent = "Searching…";
  if (await apiReady) {
    try {
      const reply = await fetch("api/search?q=" + encodeURIComponent(question));
      if (!reply.ok) throw new Error(reply.status);
      if (id === asked) show(question, { ...await reply.json(), complete: true });
    } catch {
      if (id === asked) $("status").textContent = "The search server didn’t answer. Check that it’s running, then search again.";
    }
    return;
  }
  if (!worker) {
    worker = new Worker("worker.js", { type: "module" });
    worker.onmessage = ({ data }) => {
      if (data.id !== asked) return;
      if (data.error) $("status").textContent = "The car data didn’t load. Check your connection, then search again.";
      else if (data.modelFailed) $("status").textContent = "Showing exact-word matches only. The meaning search couldn’t download; search again to retry.";
      else show(worker.question, data);
    };
  }
  worker.question = question;
  worker.postMessage({ id, question });
}

/* ---------- Drawing results ---------- */

const PLAIN = new Set("the a an and or of in on for to with what which who how is are was were does did do has have vs engine car".split(" "));
function highlight(text, question) {
  const terms = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => w.length > 1 && !PLAIN.has(w));
  if (!terms.length) return [text];
  return text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${terms.join("|")})(?![\\p{L}\\p{N}])`, "giu"))
    .map((part, i) => (i % 2 ? el("mark", { textContent: part }) : part));
}

function facts(pairs, question) {
  return el("dl", {}, ...pairs.flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, ...highlight(v, question))]));
}
const pair = (text) => { const at = text.indexOf(": "); return at < 0 ? ["", text] : [text.slice(0, at), text.slice(at + 2)]; };

function body(hit, question) {
  const lines = hit.text.split("\n").filter(Boolean), box = el("div", { className: "text" });
  if (hit.kind === "specs") { box.append(facts(lines.map(pair), question)); return box; }
  const draw = (line) => hit.kind === "table"
    ? facts(line.split(/; (?=[^:;]{1,60}: )/).map(pair), question)
    : el("p", {}, ...highlight(line.replace(/^- /, ""), question));
  let shown = 0, cut = lines.findIndex((line, i) => (shown += line.length) > SHORT && i > 0);
  if (cut < 0) cut = lines.length;
  box.append(...lines.slice(0, cut).map(draw));
  if (cut < lines.length) {
    const more = el("button", { className: "more", type: "button", textContent: "Show the rest" });
    more.onclick = () => more.replaceWith(...lines.slice(cut).map(draw));
    box.append(more);
  }
  return box;
}

const nth = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
function why(hit, complete) {
  const place = (rank, name) => (rank ? `${name} placed it ${nth(rank)}` : `${name} didn’t find it`);
  const meaning = complete ? place(hit.meaning_rank, "Meaning search") : "Meaning search is still loading";
  return el("details", { className: "why" }, el("summary", { textContent: "Why this result" }),
    el("p", { textContent: `${place(hit.keyword_rank, "Exact-word search")}. ${meaning}. These are places out of ${catalogue ? catalogue.total.toLocaleString("en") : "all"} passages.` }));
}
const source = (hit) => el("a", { className: "source", href: hit.url, target: "_blank", rel: "noopener", textContent: `Read ${hit.car} on Wikipedia` });
const place = (hit) => [hit.generation, hit.section === "Overview" && hit.kind === "specs" ? "Specifications" : hit.section].filter(Boolean).join(", ");

function setBadge(code) {
  const badge = $("badge");
  if (badge.textContent === code && badge.classList.contains("found")) return;
  badge.textContent = code;
  badge.style.fontSize = code.length > 5 ? `min(${105 / code.length}vw, 13rem)` : "";
  badge.classList.add("changing", "found");
  badge.offsetWidth;                                 // make the browser notice before animating back
  badge.classList.remove("changing");
}

function drawStrip(hit) {
  const all = (catalogue?.generations.get(hit.car) || []).filter(isGeneration), dated = all.filter((g) => /\d/.test(g));
  const list = dated.length > 1 ? dated : all;
  $("strip").replaceChildren(...(list.length < 2 ? [] : list.map((generation) => {
    const code = codeOf({ ...hit, generation }), on = generation === hit.generation;
    const name = code === model(hit.car, hit.brand) ? generation.replace(/\s*\(.*/, "") : code;
    const link = el("a", { href: "?q=" + encodeURIComponent(`${hit.car} ${generation.replace(/[();]/g, " ").replace(/\s+/g, " ").trim()}`), className: on ? "on" : "", title: generation },
      el("b", { textContent: name }), el("span", { textContent: yearsOf(generation) }));
    if (on) link.setAttribute("aria-current", "true");
    return link;
  })));
  const on = $("strip").querySelector(".on");
  if (on) $("strip").scrollLeft = on.offsetLeft - $("strip").offsetLeft - 40;
}

function show(question, { results, ms, complete }) {
  $("answer").hidden = !results.length;
  if (!results.length) {
    $("status").textContent = complete ? "Nothing matched. Try a car name from the list below, or a chassis code like W205." : "No exact-word matches. Loading the meaning search…";
    return;
  }
  $("status").textContent = complete
    ? (results.some((hit) => hit.keyword_rank) ? `Searched in ${ms} ms.` : "None of your words appear in these pages. These are the closest by meaning, so they may be off.") : "Exact-word matches so far. Loading the meaning search (about 34 MB, first time only)…";
  const [top, ...rest] = results;
  setBadge(codeOf(top));
  drawStrip(top);
  $("best").replaceChildren(
    el("div", {}, el("h2", { textContent: top.car }), el("p", { className: "where", textContent: place(top) }), source(top), why(top, complete)),
    body(top, question));
  $("others").replaceChildren(...rest.map((hit) => el("details", { className: "other" },
    el("summary", {}, el("b", { textContent: codeOf(hit) }), el("span", { textContent: `${hit.car}: ${place(hit)}` }), el("i", { textContent: "Read" })),
    el("div", {}, body(hit, question), source(hit), why(hit, complete)))));
}

/* ---------- Start ---------- */

function go(question, remember = true) {
  $("ask").value = question;
  if (remember) history.pushState(null, "", "?q=" + encodeURIComponent(question) + (new URLSearchParams(location.search).has("browser") ? "&browser" : ""));
  ask(question);
}
$("form").onsubmit = (event) => {
  event.preventDefault();
  const question = $("ask").value.trim();
  if (question.length > 1) { go(question); $("ask").blur(); }
};
// Links that hold a question (examples, generations, cars) search without reloading the page.
document.addEventListener("click", (event) => {
  const link = event.target.closest('a[href^="?q="]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  go(new URLSearchParams(link.getAttribute("href")).get("q"));
  scrollTo({ top: 0 });
});
const fromAddress = () => new URLSearchParams(location.search).get("q");
addEventListener("popstate", () => (fromAddress() ? go(fromAddress(), false) : location.reload()));

$("examples").append(...EXAMPLES.map((q) => el("li", {}, el("a", { href: "?q=" + encodeURIComponent(q), textContent: q }))));

apiReady.then((api) => {
  $("where").textContent = api
    ? "Right now your searches go to the Python server on this computer, which keeps the passages in a Postgres database."
    : "All of it runs in your browser. Your questions aren’t sent to a server.";
});

fetch("data/chunks.json").then((r) => r.json()).then(({ pages, chunks }) => {
  const generations = new Map();
  for (const [page, generation] of chunks) {
    const list = generations.get(pages[page].car) || generations.set(pages[page].car, []).get(pages[page].car);
    if (generation && !list.includes(generation)) list.push(generation);
  }
  catalogue = { generations, total: chunks.length };
  const brands = Map.groupBy ? Map.groupBy(pages, (p) => p.brand) : pages.reduce((m, p) => m.set(p.brand, [...(m.get(p.brand) || []), p]), new Map());
  const order = [...brands].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  $("cars").append(...order.map(([brand, cars]) => el("div", {}, el("h3", { textContent: brand }),
    el("ul", {}, ...cars.map((p) => el("li", {}, el("a", { href: "?q=" + encodeURIComponent(p.car), textContent: p.car })))))));
}).catch(() => { $("cars").textContent = "The car list didn’t load. Reload the page to try again."; })
  .finally(() => { if (fromAddress()) go(fromAddress(), false); });
