// app.js: every screen of the app.
//
// The part of the address after # says which screen to show:
//   #/               home            #/car/<id>/<n>     one car, one generation
//   #/cars           browse          #/compare/<id>,…   side by side
//   #/ask/<text>     answers         #/how              how it works
//
// Cars come from data/cars.json. Questions go to the Python API when it's running
// (on your own machine) and to worker.js, the in-browser engine, everywhere else.

import { bodyOf, isElectric, lastNumber, latest, monthly, readQuestion, rivals, shortlist, SORTS as WANTED } from "./advisor.js?v=3";

const $ = (id) => document.getElementById(id);
const main = $("main");

// Build an element. Text always goes in as text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key in node && typeof value !== "string") node[key] = value;
    else node.setAttribute(key === "className" ? "class" : key, value === true ? "" : value);
  }
  node.append(...children.flat(3).filter((c) => c != null && c !== false));
  return node;
}

const fill = (...nodes) => main.replaceChildren(...nodes.filter(Boolean));

/* ---------- The cars ---------- */

let cars = [], credits = {}, byTitle = new Map(), byId = new Map();
const full = (car) => (car.name.startsWith(car.brand) || car.title.startsWith(car.name) ? car.name : `${car.brand} ${car.name}`);
const link = (car, n = latest(car)) => `#/car/${car.id}` + (n === latest(car) ? "" : `/${n}`);
const plain = (text) => text.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, " ").trim();

const money = (lakh) => (lakh >= 100 ? `₹${(lakh / 100).toFixed(2)} crore` : `₹${+lakh.toFixed(1)} lakh`);
const priceRange = ({ low, high }) => (high && high !== low ? `${money(low)} to ${money(high)}` : money(low));
const firstOf = (text) => (text || "").split(/(?<=\)),? |, (?=[A-Z0-9])/)[0];

/* ---------- Small shared pieces ---------- */

const shot = (key, alt, small = true) => el("div", { className: "shot" }, key && el("img", { src: `img/${key}${small ? "-s" : ""}.webp`, alt, loading: "lazy" }));
function credit(key) {
  const c = credits[key];
  return c && el("p", { className: "credit" }, "Photo: ", el("a", { href: c.page }, c.by), c.licence && `, ${c.licence}`);
}

let picked = [];             // cars waiting in the compare tray
const MOST = 3;
function toggle(id) {
  picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-MOST);
  drawTray();
  document.querySelectorAll("[data-pick]").forEach(paintPick);
}
function paintPick(button) {
  const on = picked.includes(button.dataset.pick);
  button.setAttribute("aria-pressed", on);
  button.textContent = on ? "Added" : "Compare";
}
function pickButton(car, className) {
  const button = el("button", { type: "button", className, "data-pick": car.id, "aria-label": `Compare ${full(car)}`, onclick: () => toggle(car.id) });
  paintPick(button);
  return button;
}
function drawTray() {
  const onCompare = location.hash.startsWith("#/compare");
  $("tray").hidden = !picked.length || onCompare;
  $("tray").replaceChildren(
    el("ul", { "aria-label": "Cars to compare" }, picked.map((id) => el("li", {}, full(byId.get(id)), el("button", { type: "button", "aria-label": `Remove ${full(byId.get(id))}`, onclick: () => toggle(id) }, "Remove")))),
    picked.length < 2 ? el("span", {}, "Add another car to compare") : el("a", { className: "button", href: `#/compare/${picked.join(",")}` }, `Compare ${picked.length} cars`));
}

function tile(car, big = false) {
  const g = car.generations[latest(car)];
  return el("article", { className: "tile" },
    el("a", { href: link(car) }, shot(g.photo, "", !big), el("h3", {}, full(car)),
      el("p", {}, car.india ? `From ${money(car.india.low)}` : "No new-car price for India"),
      el("p", { className: "quiet" }, [g.code, car.india?.fuel?.replaceAll("Petrol-Electric Hybrid", "Hybrid") || (isElectric(car) && "Electric")].filter(Boolean).join(", "))),
    pickButton(car, "add"));
}

/* ---------- Search box with suggestions ---------- */

function suggestions(text) {
  const wanted = plain(text).split(" ").filter(Boolean);
  if (!wanted.length) return [];
  const found = [];
  for (const car of cars) {
    const name = plain(car.title), hit = wanted.every((w) => name.includes(w));
    if (hit) found.push({ car, n: latest(car), score: name.startsWith(wanted.join(" ")) || plain(car.name).startsWith(wanted.join(" ")) ? 0 : 1 });
    if (hit && car.generations.length > 1 && !wanted.some((w) => /\d{2}/.test(w))) continue;
    car.generations.forEach((g, n) => {
      const code = plain(g.label);
      if (g.code && n !== latest(car) | !hit && wanted.some((w) => code.split(" ").includes(w)) && wanted.every((w) => (name + " " + code).includes(w))) found.push({ car, n, score: 0 });
    });
  }
  return found.sort((a, b) => a.score - b.score).slice(0, 6);
}

function searchBox(form, { placeholder, scope = "" }) {
  const list = el("ul", { className: "suggest", hidden: true });
  const input = el("input", { type: "search", "aria-label": placeholder, placeholder, autocomplete: "off", maxlength: "200", enterkeyhint: "search" });
  let active = -1;
  const close = () => { list.hidden = true; active = -1; };
  const draw = () => {
    active = -1;
    const text = input.value.trim(), found = scope ? [] : suggestions(text);
    list.hidden = !found.length;
    list.replaceChildren(...found.map(({ car, n }) => {
      const g = car.generations[n];
      return el("li", {}, el("a", { href: link(car, n), onclick: () => { input.value = ""; close(); } }, g.photo && el("img", { src: `img/${g.photo}-s.webp`, alt: "" }),
        el("span", {}, full(car), el("span", { className: "quiet" }, ["", g.code, g.years].filter((x, i) => !i || x).join("  ")))));
    }), found.length && el("li", {}, el("a", { href: `#/ask/${encodeURIComponent(text)}`, onclick: close }, `Search all pages for “${text}”`)));
  };
  input.oninput = draw;
  input.onfocus = draw;
  form.onkeydown = (event) => {
    const links = [...list.querySelectorAll("a")];
    if (event.key === "Escape") close();
    if (list.hidden || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    active = (active + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
    links[active].focus();
  };
  form.onfocusout = (event) => { if (!form.contains(event.relatedTarget)) close(); };
  form.onsubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (text.length < 2) return input.focus();
    close();
    const exact = !scope && suggestions(text).find(({ car, n }) => [plain(car.title), plain(car.name), plain(full(car)), plain(car.generations[n].code)].includes(plain(text)));
    if (exact) input.value = "";
    location.hash = exact ? link(exact.car, exact.n) : `#/ask/${encodeURIComponent(text + (scope && !plain(text).includes(plain(scope)) ? ` (${scope})` : ""))}`;
  };
  form.replaceChildren(input, el("button", { type: "submit" }, "Search"), list);
  return form;
}

/* ---------- Asking questions ---------- */

const local = ["localhost", "127.0.0.1"].includes(location.hostname);
const apiReady = local && !location.search.includes("browser") ? fetch("api/health").then((r) => r.ok).catch(() => false) : Promise.resolve(false);
let worker, asked = 0, listener;

async function ask(question, draw) {
  const id = ++asked;
  listener = draw;
  if (await apiReady) {
    try {
      const reply = await fetch("api/search?q=" + encodeURIComponent(question));
      if (!reply.ok) throw new Error(reply.status);
      const data = await reply.json();
      if (id === asked) draw({ ...data, complete: true });
    } catch { if (id === asked) draw({ error: "The search server didn’t answer. Check that it’s running, then search again." }); }
    return;
  }
  if (!worker) {
    worker = new Worker("worker.js?v=3", { type: "module" });
    worker.onmessage = ({ data }) => {
      if (data.id !== asked) return;
      if (data.error) listener({ error: "The car pages didn’t load. Check your connection, then search again." });
      else if (data.modelFailed) listener({ modelFailed: true });
      else listener(data);
    };
  }
  worker.postMessage({ id, question });
}

const DULL = new Set("the a an and or of in on for to with what which who how is are was were does did do has have vs engine car much many".split(" "));
function highlight(text, question) {
  const terms = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => w.length > 1 && !DULL.has(w));
  if (!terms.length) return [text];
  return text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${terms.join("|")})(?![\\p{L}\\p{N}])`, "giu")).map((part, i) => (i % 2 ? el("mark", {}, part) : part));
}
const pair = (text) => { const at = text.indexOf(": "); return at < 0 ? ["", text] : [text.slice(0, at), text.slice(at + 2)]; };
const factList = (pairs, question = "") => el("dl", { className: "facts" }, pairs.map(([k, v]) => [el("dt", {}, k), el("dd", {}, highlight(v, question))]));

function passage(hit, question) {
  const lines = hit.text.split("\n").filter(Boolean), box = el("div", { className: "passage" });
  if (hit.kind === "specs") { box.append(factList(lines.map(pair), question)); return box; }
  const draw = (line) => (hit.kind === "table" ? factList(line.split(/; (?=[^:;]{1,60}: )/).map(pair), question) : el("p", {}, ...highlight(line.replace(/^- /, ""), question)));
  let length = 0, cut = lines.findIndex((line, i) => (length += line.length) > 700 && i > 0);
  if (cut < 0) cut = lines.length;
  box.append(...lines.slice(0, cut).map(draw));
  if (cut < lines.length) {
    const more = el("button", { className: "more", type: "button", onclick: () => more.replaceWith(...lines.slice(cut).map(draw)) }, "Show the rest");
    box.append(more);
  }
  return box;
}

// Match a search result to its car and generation, so it gets a photo and a link.
function carOf(hit) {
  const car = byTitle.get(hit.car), n = car.generations.findIndex((g) => g.label && g.label === hit.generation);
  return { car, n: n < 0 ? latest(car) : n, exact: n >= 0 };
}
const whereIn = (hit) => [hit.generation, hit.section === "Overview" ? (hit.kind === "specs" ? "Specifications" : "") : hit.section.replaceAll(" > ", ", ")].filter(Boolean).join(": ");

/* ---------- Screens ---------- */

const TRIES = ["What engine is in the W206 C 63 S?", "7-seat SUV under 1.5 crore", "Fastest electric car under 1 crore"];
const HERO = "mercedes-amg-gt", LEAD = ["porsche-911-992", "mercedes-benz-s-class-w223", "bmw-m5", "land-rover-defender-l663", "audi-q8"];

function home() {
  const star = byId.get(HERO), photo = star.generations[latest(star)].photo;
  fill(
    el("section", { className: "hero" }, el("img", { src: `img/${photo}.webp`, alt: "", fetchpriority: "high" }),
      el("div", {}, el("h1", {}, "Know exactly which car you’re looking at"),
        el("p", {}, "Prices, power, boot space and every generation of 92 premium cars. Look one up, describe the car you want, or ask a question."),
        searchBox(el("form", { className: "search", role: "search" }), { placeholder: "Search a car or ask a question" }),
        el("ul", { className: "tries", "aria-label": "Questions to try" }, TRIES.map((q) => el("li", {}, el("a", { href: `#/ask/${encodeURIComponent(q)}` }, q))))),
      credit(photo)),
    el("section", { className: "band" }, el("h2", {}, "Start with one of these"), el("div", { className: "lead" }, LEAD.map((id) => tile(byId.get(id), true))),
      el("p", { className: "note" }, el("a", { className: "button", href: "#/cars" }, `See all ${cars.length} cars`))),
    evolution(["bmw-m3", "mercedes-benz-g-class", "bmw-m5", "porsche-911-gt3"]));
}

// One car through the years. Picking a generation fades to its photo and moves its length bar.
function evolution(ids, title = "Same badge, different car", start = 0) {
  const stage = el("div", { className: "evo-stage" }), facts = el("dl", { className: "evo-facts" }), codes = el("div", { className: "evo-codes", role: "group", "aria-label": "Generation" });
  const by = el("div", {}), go = el("a", { className: "button" }), chips = el("div", { className: "chips", role: "group", "aria-label": "Car" });
  const lengthOf = (g) => lastNumber((g.specs.Length || "").replace(/^[\d,.]+[–-]/, ""), "mm");
  const pickGen = (car, n) => {
    const g = car.generations[n], longest = Math.max(...car.generations.map((x) => lengthOf(x) || 0)), length = lengthOf(g);
    [...codes.children].forEach((b, i) => b.setAttribute("aria-pressed", i === n));
    [...stage.children].forEach((img, i) => img.classList.toggle("on", i === n));
    const fact = (label, value, extra) => value && el("div", {}, el("dt", {}, label), el("dd", {}, value, extra));
    const bar = facts.querySelector(".bar i")?.style.width || "0%", now = el("i", { style: `width:${bar}` });
    facts.replaceChildren(...[fact("Built", g.years), fact("Engine", firstOf(g.specs.Engines)), fact("Gearbox", firstOf(g.specs.Gearbox)),
      length && fact("Length", `${length.toLocaleString("en-IN")} mm`, el("span", { className: "bar" }, now))].filter(Boolean));
    if (length) { now.offsetWidth; now.style.width = `${(100 * length) / longest}%`; }
    go.href = link(car, n);
    by.replaceChildren(credit(g.photo));
    go.textContent = `See the ${g.code || car.name}`;
  };
  const pickCar = (car, n = 0) => {
    [...chips.children].forEach((b) => b.setAttribute("aria-pressed", b.textContent === full(car)));
    stage.replaceChildren(...car.generations.map((g) => el("img", { src: `img/${g.photo}.webp`, alt: `${full(car)} ${g.code}`, loading: "lazy" })));
    codes.replaceChildren(...car.generations.map((g, n) => el("button", { type: "button", onclick: () => pickGen(car, n) }, el("b", {}, g.code), el("span", {}, (g.years.match(/\d{4}/) || [""])[0]))));
    pickGen(car, n);
  };
  const list = ids.map((id) => byId.get(id));
  chips.append(...list.map((car) => el("button", { type: "button", onclick: () => pickCar(car) }, full(car))));
  pickCar(list[0], start);
  return el("section", { className: "band dark evo" }, el("div", { className: "evo-head" }, el("h2", {}, title), list.length > 1 && chips), stage, codes, el("div", { className: "evo-foot" }, facts, go), by);
}

function gens(car, current) {
  return el("div", { className: "gens" }, car.generations.map((g, n) => el("a", { href: link(car, n), "aria-current": n === current ? "true" : null },
    shot(g.photo, ""), el("b", {}, g.code || g.label.replace(/\s*\(.*/, "") || car.name), el("span", { className: "quiet" }, g.years))));
}

const BUDGETS = { "Under ₹75 lakh": [0, 75], "₹75 lakh to ₹1.5 crore": [75, 150], "₹1.5 to ₹3 crore": [150, 300], "Over ₹3 crore": [300, 1e9] };
const SORTS = {
  "Brand": (a, b) => a.brand.localeCompare(b.brand) || full(a).localeCompare(full(b), "en", { numeric: true }),
  "Lowest price": (a, b) => (a.india?.low ?? 1e9) - (b.india?.low ?? 1e9),
  "Most power": (a, b) => (lastNumber(b.india?.power, "hp") || 0) - (lastNumber(a.india?.power, "hp") || 0),
  "Biggest boot": (a, b) => (b.india?.boot || 0) - (a.india?.boot || 0),
};
const chosen = { brand: "", body: "", budget: "", sort: "Lowest price" };

function browse() {
  const grid = el("div", { className: "tiles" }), count = el("output", {});
  const draw = () => {
    const [min, max] = BUDGETS[chosen.budget] || [0, Infinity];
    const list = cars.filter((c) => (!chosen.brand || c.brand === chosen.brand) && (!chosen.body || (chosen.body === "Electric" ? isElectric(c) : bodyOf(c) === chosen.body))
      && (!chosen.budget || (c.india && c.india.low >= min && c.india.low < max))).sort(SORTS[chosen.sort]);
    count.textContent = `${list.length} ${list.length === 1 ? "car" : "cars"}`;
    grid.replaceChildren(...(list.length ? list.map((car) => tile(car)) : [el("p", {}, "No car fits all of that. Try a wider budget or another body type.")]));
  };
  const filter = (label, key, options, any) => {
    const select = el("select", { onchange: () => { chosen[key] = select.value; draw(); } }, any && el("option", { value: "" }, any), options.map((o) => el("option", { value: o }, o)));
    select.value = chosen[key];
    return el("label", {}, label, select);
  };
  fill(el("section", { className: "band" }, el("h1", {}, "Cars"),
    el("div", { className: "filters" },
      filter("Brand", "brand", [...new Set(cars.map((c) => c.brand))].sort((a, b) => a.localeCompare(b)), "All brands"),
      filter("Type", "body", ["SUV", "Saloon, estate or hatch", "Coupé or convertible", "MPV", "Electric"], "Any type"),
      filter("Starting price", "budget", Object.keys(BUDGETS), "Any price"),
      filter("Sort by", "sort", Object.keys(SORTS)), count), grid));
  draw();
}

function carPage(id, n) {
  const car = byId.get(id);
  if (!car) return missing();
  n = n === undefined || !car.generations[n] ? latest(car) : +n;
  const g = car.generations[n], india = n === latest(car) ? car.india : null;
  const number = (label, value, small) => value && el("div", {}, el("dt", {}, label), el("dd", {}, String(value), small && el("small", {}, small)));
  const size = (key) => { const m = (g.specs[key] || "").match(/[\d,.]+(?:[–-][\d,.]+)? mm/); return m && m[0]; };
  const numbers = india
    ? [number("Price in India", priceRange(india), "ex-showroom"), number("Power", india.power, [india.variants.length > 1 && "differs by version", /Electric Hybrid/.test(india.fuel) && "may exclude the electric motor"].filter(Boolean).join(", ")), number("Torque", india.torque), number("Boot", india.boot && `${india.boot} litres`), number("0 to 100 km/h", india.more["0 to 100 km/h"]?.replace(/ ?s$/, " seconds")), number("Seats", india.seats)]
    : [number("Built", g.years), number("Power", g.specs["Power output"] && firstOf(g.specs["Power output"])), number("Length", size("Length")), number("Wheelbase", size("Wheelbase"))];
  const title = full(car), scope = [car.title.replace(/\s*\(.*/, ""), g.code].filter(Boolean).join(" ");

  fill(
    el("section", { className: "car-hero" },
      el("div", { className: "car-photo", style: g.photo && `background-image:url(img/${g.photo}-s.webp)` }, g.photo && el("img", { src: `img/${g.photo}.webp`, alt: `${title} ${g.code}` })),
      el("div", { className: "car-title" }, el("div", {}, el("h1", {}, title.replace("-", "\u2011")), el("p", {}, [g.code, g.years].filter(Boolean).join(", "))), pickButton(car, "button")),
      el("dl", { className: "numbers" }, numbers), credit(g.photo)),
    india && el("section", { className: "band" }, el("h2", {}, "On sale in India"),
      el("p", {}, `Read from `, el("a", { href: india.source }, "Autocar India"), ` on ${new Date(india.checked).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.${latest(car) < car.generations.length - 1 ? ` India still gets the ${g.code || g.years}. A newer generation is out elsewhere.` : ""}`), el("br"),
      el("div", { className: "split" },
        el("div", {}, factList([["Engine", india.engine], ["Fuel", india.fuel], ["Gearbox", india.gearbox], ["Range", india.range], ["Airbags", india.airbags], ...Object.entries(india.more)].filter(([, v]) => v)),
          india.equipment?.length > 0 && [el("br"), el("h3", {}, "Equipment highlights"), el("ul", { className: "kit" }, india.equipment.map((x) => el("li", {}, x)))]),
        el("div", {}, el("h3", {}, `${india.variants.length} ${india.variants.length === 1 ? "version" : "versions"}`),
          el("table", { className: "variants" }, el("thead", {}, el("tr", {}, ["Version", "Ex-showroom", "On-road, Delhi"].map((h) => el("th", { scope: "col" }, h)))),
            el("tbody", {}, india.variants.map((v) => el("tr", {}, el("td", {}, v.name), el("td", {}, money(v.lakh)), el("td", {}, v.road ? money(v.road) : "Not listed"))))),
          el("p", { className: "quiet note" }, "On-road adds tax, registration and insurance. Optional extras aren’t in our source, so check the maker’s configurator for those."), loan(india)))),
    !car.india && n === latest(car) && el("section", { className: "band" }, el("h2", {}, "Not listed new in India"), el("p", {}, "There’s no current India price for this car in our source.")),
    car.generations.length > 1 && el("section", { className: "band mist" }, el("h2", {}, "Generations"), gens(car, n)),
    el("section", { className: "band split" },
      el("div", {}, el("p", { className: "about" }, car.about), el("p", { className: "note" }, el("a", { href: car.url }, "Read more on Wikipedia"))),
      el("div", {}, el("h2", {}, "Specifications"), el("p", { className: "quiet note" }, `${g.code || title}, all markets.`), el("br"), factList(Object.entries(g.specs)))),
    india && alsoConsider(car),
    el("section", { className: "band dark" }, el("h2", {}, `Ask about the ${g.code || car.name}`), el("p", { className: "quiet" }, "Search everything we hold on this car: engines, special editions, motorsport, safety tests."),
      searchBox(el("form", { className: "search askbar", role: "search" }), { placeholder: "For example: special editions", scope })));
  const strip = main.querySelector(".gens"), here = strip?.querySelector("[aria-current]");
  if (here) strip.scrollLeft = here.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + here.clientWidth / 2;
  document.title = `${title} ${g.code} | Chassis Code`;
}

function alsoConsider(car) {
  const others = rivals(cars, car);
  return others.length > 0 && el("section", { className: "band mist" }, el("div", { className: "row" }, el("h2", {}, "Also consider"),
    el("a", { className: "button", href: `#/compare/${[car, ...others].slice(0, MOST).map((c) => c.id).join(",")}` }, `Compare with the ${others.slice(0, MOST - 1).map((c) => c.name).join(" and ")}`)),
    el("p", { className: "quiet" }, "Other brands’ cars of the same type, closest in price, power and size."), el("div", { className: "tiles three" }, others.map((c) => tile(c))));
}

function loan(india) {
  const version = el("select", {}, india.variants.map((v, i) => el("option", { value: i }, v.name)));
  const slider = (min, max, step, value) => el("input", { type: "range", min, max, step, value: String(value), oninput: () => draw() });
  const down = slider("10", "80", "5", 20), years = slider("1", "7", "1", 5), rate = slider("7", "14", "0.25", 9);
  const result = el("p", { className: "emi", role: "status" }), detail = el("p", { className: "quiet" });
  const row = (label, input) => { const out = el("output", {}); return [el("label", {}, el("span", {}, label, out), input), out]; };
  const [downRow, downOut] = row("Down payment", down), [yearsRow, yearsOut] = row("Loan length", years), [rateRow, rateOut] = row("Interest rate", rate);
  const rupees = (lakh) => `₹${Math.round(lakh * 1e5).toLocaleString("en-IN")}`;
  function draw() {
    const v = india.variants[version.value], price = v.road || v.lakh, borrowed = price * (1 - down.value / 100), each = monthly(borrowed, +rate.value, +years.value);
    downOut.textContent = `${down.value}%, ${money(price * down.value / 100)}`;
    yearsOut.textContent = `${years.value} ${years.value === "1" ? "year" : "years"}`;
    rateOut.textContent = `${rate.value}% a year`;
    result.replaceChildren(el("b", {}, rupees(each)), " a month");
    detail.textContent = `On the ${v.road ? "Delhi on-road" : "ex-showroom"} price of ${money(price)}. Total interest ${money(each * years.value * 12 - borrowed)}. An estimate: your bank sets the real rate.`;
  }
  version.onchange = draw;
  draw();
  return el("div", { className: "loan" }, el("h3", {}, "Monthly payment"), el("label", {}, el("span", {}, "Version"), version), downRow, yearsRow, rateRow, result, detail);
}

function comparePage(ids) {
  const list = ids.map((id) => byId.get(id)).filter(Boolean).slice(0, MOST);
  picked = list.map((c) => c.id);
  const go = (next) => { location.hash = `#/compare/${next.join(",")}`; };
  const chooser = (at) => {
    const select = el("select", { "aria-label": at < list.length ? `Change ${full(list[at])}` : "Add a car", onchange: () => { const next = [...picked]; next[at] = select.value; go([...new Set(next.filter(Boolean))]); } },
      el("option", { value: "" }, at < list.length ? "Remove" : "Add a car"),
      [...cars].sort(SORTS.Brand).map((c) => el("option", { value: c.id }, c.brand === c.name.slice(0, c.brand.length) ? c.name : `${c.brand}: ${c.name}`)));
    select.value = list[at]?.id || "";
    return select;
  };
  const spec = (car, key) => car.generations[latest(car)].specs[key];
  const mm = (key) => (c) => lastNumber(c.india?.more[key] || spec(c, key), "mm");
  const comma = (unit) => (v) => `${v.toLocaleString("en-IN")} ${unit}`;
  // Each row: label, how to read the number, how to write it, and which end is better (if either is).
  const measured = [
    ["Price from", (c) => c.india?.low, money, "low"], ["Power", (c) => lastNumber(c.india?.power, "hp"), comma("hp"), "high"],
    ["Torque", (c) => lastNumber(c.india?.torque, "Nm"), comma("Nm"), "high"], ["Boot", (c) => c.india?.boot, comma("litres"), "high"],
    ["0 to 100 km/h", (c) => lastNumber(c.india?.more["0 to 100 km/h"], "s"), (v) => `${v} seconds`, "low"],
    ["Length", mm("Length"), comma("mm")], ["Width", mm("Width"), comma("mm")], ["Height", mm("Height"), comma("mm")], ["Wheelbase", mm("Wheelbase"), comma("mm")],
  ];
  const written = [["Price range", (c) => c.india && priceRange(c.india)], ["Engine", (c) => c.india?.engine || firstOf(spec(c, "Engines"))], ["Fuel", (c) => c.india?.fuel], ["Gearbox", (c) => c.india?.gearbox || firstOf(spec(c, "Gearbox"))],
    ["Drive", (c) => c.india?.more.Drive || firstOf(spec(c, "Layout"))], ["Seats", (c) => c.india?.seats], ["Airbags", (c) => c.india?.airbags], ["Equipment", (c) => c.india?.equipment?.join(", ")]];
  const slots = Math.min(MOST, Math.max(2, list.length + 1));
  const blank = (row) => row.concat(Array.from({ length: slots - list.length }, () => el("td", {})));
  const rows = measured.map(([label, read, write, better]) => {
    const values = list.map(read), known = values.filter((v) => v != null), max = Math.max(...known);
    const win = better && known.length > 1 && new Set(known).size > 1 ? (better === "low" ? Math.min(...known) : max) : null;
    return el("tr", {}, el("th", { scope: "row" }, label), blank(values.map((v) => el("td", { className: v != null && v === win ? "top-figure" : null },
      v == null ? el("span", { className: "quiet" }, "Not listed") : [el("b", {}, write(v)), el("span", { className: "bar" }, el("i", { style: `width:${(100 * v) / max}%` }))]))));
  }).concat(written.map(([label, read]) => el("tr", {}, el("th", { scope: "row" }, label), blank(list.map((c) => el("td", {}, read(c) || el("span", { className: "quiet" }, "Not listed")))))));

  fill(el("section", { className: "band" }, el("h1", {}, "Compare"), !list.length && el("p", { className: "note" }, "Choose two or three cars to see them side by side."),
    el("div", { className: "compare" }, el("table", {}, el("colgroup", {}, el("col"), Array.from({ length: slots }, () => el("col"))),
      el("thead", {}, el("tr", {}, el("td", {}), Array.from({ length: slots }, (_, i) => el("th", { scope: "col" },
        list[i] && [el("a", { href: link(list[i]) }, shot(list[i].generations[latest(list[i])].photo, full(list[i]))), el("h3", {}, full(list[i])), el("p", { className: "quiet" }, list[i].generations[latest(list[i])].code || "\u00a0")], chooser(i))))),
      list.length > 0 && el("tbody", {}, rows))),
    list.length > 0 && el("p", { className: "quiet note" }, "Yellow marks the lowest price, the quickest time or the highest figure. Figures are for the car sold in India where there is one, and for the newest generation elsewhere if not. Power and torque are for the version our source features, so other versions can differ. For plug-in hybrids, power may be the engine alone.")));
}

const UNCOVERED = /\b(tata|mahindra|maruti|suzuki|honda|nissan|renault|bugatti|pagani|koenigsegg|citroen|peugeot|mazda|subaru|cadillac|chevrolet|genesis|lotus|polestar|rivian|lucid|xiaomi|vinfast)\b/i;

function advice(question, want) {
  const list = shortlist(cars, want), sort = WANTED[want.sort], best = list.slice(0, 3), rest = list.slice(3, 12);
  const read = [want.max < Infinity && (want.min ? `${money(want.min)} to ${money(want.max)}` : `Up to ${money(want.max)}`), want.max === Infinity && want.min > 0 && `Over ${money(want.min)}`,
    want.brands.length > 0 && want.brands.join(", "), want.fuel, want.body, want.seats > 0 && `${want.seats} seats or more`, want.boot > 0 && `Boot of ${want.boot} litres or more`, sort && sort.say[0].toUpperCase() + sort.say.slice(1)].filter(Boolean);
  const card = ({ car, why, unsure }) => { const t = tile(car); t.querySelector("h3").after(...[why && el("p", { className: "why" }, why), unsure && el("p", { className: "quiet" }, "Our figure may be for a version above your budget")].filter(Boolean)); return t; };
  fill(el("section", { className: "answer-top" }, el("h1", {}, question), el("p", { role: "status" }, `${list.length || "No"} ${list.length === 1 ? "car fits" : "cars fit"}, from ${cars.filter((c) => c.india).length} on sale in India.`),
      el("ul", { className: "read", "aria-label": "How we read your question" }, read.map((x) => el("li", {}, x)))),
    list.length ? el("section", { className: "band" }, el("div", { className: "row" }, el("h2", {}, best.length > 1 ? "Best fits" : "Best fit"), best.length > 1 && el("a", { className: "button", href: `#/compare/${best.map((x) => x.car.id).join(",")}` }, `Compare these ${best.length}`)),
      el("div", { className: "tiles three" }, best.map(card)), rest.length > 0 && [el("h2", { className: "later" }, "Also fit"), el("div", { className: "tiles" }, rest.map(card))])
      : el("section", { className: "band" }, el("h2", {}, "Nothing fits all of that"), el("p", { className: "note" }, "Raise the budget or drop one of the conditions above, then search again.")),
    el("section", { className: "band mist" }, el("p", { className: "note" }, "Matched on starting ex-showroom prices and specifications, not opinion. A car appears if its cheapest version is in budget, so the engine you want may cost more. Cars without a listed figure come last.")));
}

function answers(question) {
  const want = readQuestion(question, [...new Set(cars.map((c) => c.brand))]);
  if (want) return advice(question, want);
  const status = el("p", { role: "status" }, "Searching…"), quote = el("div", { className: "quote" }), body = el("div", {});
  fill(el("section", { className: "answer-top" }, el("h1", {}, question), status, quote), body);
  const missingMake = question.match(UNCOVERED)?.[0];
  ask(question, (reply) => {
    if (reply.error) { status.textContent = reply.error; return; }
    if (reply.modelFailed) { status.textContent = "Showing exact-word matches only. The meaning search couldn’t download. Search again to retry."; return; }
    const { results, ms, complete, line, onTopic = true } = reply;
    if (line) {
      const from = results[line.place], at = carOf(from);
      quote.replaceChildren(el("h2", {}, "Closest line in the source"), el("blockquote", {}, ...highlight(line.line, question)), el("p", {}, el("a", { href: link(at.car, at.n) }, [full(at.car), at.car.generations[at.n].code].filter(Boolean).join(" ")), ", ", el("a", { href: from.url }, "Wikipedia")));
      if (body.childElementCount) return;             // the passages are already on screen
    }
    status.textContent = missingMake ? `We don’t cover ${missingMake[0].toUpperCase() + missingMake.slice(1)}. These are the closest passages about cars we do cover.` : !onTopic ? "This doesn’t look like a question about our cars, so these matches are probably wrong." : !complete ? "These match your exact words. Better matches are loading (34 MB, first time only)."
      : results.some((h) => h.keyword_rank) ? `Best passages from ${cars.length} Wikipedia articles, found in ${ms} ms.` : "None of your words appear in our pages. These are the closest by meaning, so they may be off.";
    if (!results.length) return;
    const [top, ...rest] = results, { car, n } = carOf(top), g = car.generations[n];
    body.replaceChildren(el("section", { className: "band" },
      el("div", { className: "best" },
        el("div", {}, el("a", { href: link(car, n) }, shot(g.photo, "", false)), credit(g.photo), el("br"), el("h2", {}, full(car)), el("p", { className: "quiet note" }, whereIn(top)),
          el("p", { className: "note" }, el("a", { className: "button", href: link(car, n) }, `See the ${g.code || car.name}`)), el("p", { className: "note" }, el("a", { href: top.url }, "Check the source on Wikipedia"))),
        passage(top, question))),
      car.generations.length < 2 ? "" : evolution([car.id], `Every ${full(car)} generation`, n),
      el("section", { className: "band" }, el("h2", {}, "Other matches"),
      el("ul", { className: "others" }, rest.map((hit) => { const at = carOf(hit); return el("li", {}, el("details", {},
        el("summary", {}, shot(at.car.generations[at.n].photo, ""), el("div", {}, el("h3", {}, full(at.car)), el("span", { className: "quiet" }, whereIn(hit)))),
        el("div", {}, passage(hit, question), el("p", { className: "note" }, el("a", { href: link(at.car, at.n) }, "See this car"), "  ", el("a", { href: hit.url }, "Wikipedia source"))))); }))));
  });
}

const DEMOS = ["What engine does the W205 C63 S have?", "How much power does the AMG GT Black Series make?", "How many E30 M3s were built?"];
function how() {
  const table = el("div", {}), nth = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
  const run = (question) => {
    pick.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.textContent === question));
    table.replaceChildren(el("p", { className: "note", role: "status" }, "Searching…"));
    ask(question, ({ results, complete, error, modelFailed }) => {
      if (error || modelFailed) { table.replaceChildren(el("p", { className: "note" }, error || "The meaning search couldn’t download. Pick a question to retry.")); return; }
      const cell = (rank, ready = true) => el("td", {}, !ready ? "Loading" : rank ? nth(rank) : "Not in its top 40");
      table.replaceChildren(el("table", { className: "ranks" }, el("thead", {}, el("tr", {}, ["Final place", "Passage", "By exact words", "By meaning"].map((h) => el("th", { scope: "col" }, h)))),
        el("tbody", {}, results.map((hit, i) => el("tr", { className: i ? null : "first" }, el("td", {}, nth(i + 1)), el("td", {}, hit.car, el("div", { className: "quiet" }, whereIn(hit))), cell(hit.keyword_rank), cell(hit.meaning_rank, complete))))));
    });
  };
  const pick = el("div", { className: "pick" }, DEMOS.map((q) => el("button", { type: "button", onclick: () => run(q) }, q)));
  fill(
    el("section", { className: "band dark" }, el("h1", {}, "How it works"), el("p", { className: "quiet note" }, "Every question is first sorted into one of two kinds. Buying questions are answered from a price table. Everything else is answered from passages, each labelled with its exact generation."),
      el("ol", { className: "steps" },
        el("li", {}, el("h3", {}, "Collect"), el("p", { className: "quiet" }, `Save the Wikipedia article for each of ${cars.length} cars, with the exact version, so sources can be checked.`)),
        el("li", {}, el("h3", {}, "Cut and label"), el("p", { className: "quiet" }, "Split each article by section and write the car and generation on every piece."), el("code", {}, "BMW M3, E46 generation, Engine")),
        el("li", {}, el("h3", {}, "Search twice"), el("p", { className: "quiet" }, "One search looks for your exact words. The other looks for the same meaning in different words."), el("code", {}, "“boot space” also finds “luggage capacity”")),
        el("li", {}, el("h3", {}, "Merge"), el("p", { className: "quiet" }, "Passages that rank well in both lists rise to the top. If you name a code such as W205, that car goes first.")),
        el("li", {}, el("h3", {}, "Quote"), el("p", { className: "quiet" }, "Compare every sentence in the top three passages with your question, and show the closest one word for word.")))),
    el("section", { className: "band" }, el("h2", {}, "Watch it rank"), el("p", {}, "Pick a question. The table shows where each search placed a passage, and where it finished after merging."), pick, table),
    el("section", { className: "band dark split" },
      el("div", {}, el("h2", {}, "Two kinds of question"), el("p", { className: "quiet note" }, "“SUV under 80 lakh” isn’t written in any article, so searching text for it fails. Those questions become filters instead. Try both.")),
      el("div", { className: "kinds" }, [["Buying, from the price table", "SUV under 80 lakh with a big boot"], ["Facts, from the passages", "Where is the Range Rover Evoque made?"]].map(([kind, q]) => el("a", { href: `#/ask/${encodeURIComponent(q)}` }, el("span", { className: "quiet" }, kind), el("b", {}, q))))),
    el("section", { className: "band mist split" },
      el("div", {}, el("h2", {}, "Does it work?"), el("p", { className: "note" }, "Forty test questions with known answers. A result counts only if the right car, the right generation and the fact itself are in the top five.")),
      el("div", {}, el("div", { className: "scores" }, [["Exact words only", 34], ["Meaning only", 33], ["Both together", 39]].map(([label, n]) => el("div", { className: n === 39 ? "top-figure" : null }, el("span", {}, label), el("b", {}, `${n} of 40`), el("span", { className: "bar" }, el("i", { style: `width:${n * 2.5}%` }))))),
        el("p", { className: "quiet note" }, "The right passage comes first 26 times out of 40, and the quoted line holds the fact 24 times out of 40, so read the passage too. The questions were written alongside the search, not collected from real users."),
        el("h3", { className: "later" }, "Tried and left out"), el("p", { className: "note" }, "A second AI model that re-sorts the results, and a boost for naming a car. Neither did better on the 15 questions kept aside for checking, so neither is here."))),
    el("section", { className: "band split" },
      el("div", {}, el("h2", {}, "Where it runs"), el("p", { className: "note", id: "where" })),
      el("div", {}, factList([["Prepare data", "Python"], ["Store and search", "Postgres with pgvector"], ["Serve", "FastAPI"], ["Live site", "The same search in JavaScript, in your browser"]]), el("p", { className: "note" }, el("a", { href: "https://github.com/shozaammm/chassis-code/blob/main/HOW_IT_WORKS.md" }, "Read how every file works")))));
  apiReady.then((api) => { if ($("where")) $("where").textContent = api ? "Right now, questions go to the Python server on this computer." : "Questions are answered inside your browser. Nothing you type is sent to a server."; });
  run(DEMOS[0]);
}

const missing = () => fill(el("section", { className: "band" }, el("h1", {}, "That page doesn’t exist"), el("p", { className: "note" }, el("a", { className: "button", href: "#/cars" }, "See all cars"))));

/* ---------- Moving between screens ---------- */

// Where the browser supports it, the photo you click grows into the next page's photo.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let clicked;
addEventListener("click", (event) => { clicked = event.target.closest?.('a[href^="#/car/"]')?.querySelector("img"); }, true);
function move() {
  if (!document.startViewTransition || calm.matches) return show(false);
  if (clicked) {
    main.querySelectorAll(".car-photo img").forEach((img) => { img.style.viewTransitionName = "none"; });
    clicked.style.viewTransitionName = "car";
  }
  clicked = null;
  document.startViewTransition(() => show(false));
}

function show(first) {
  const [, screen = "", ...rest] = location.hash.split("/");
  const text = decodeURIComponent(rest.join("/"));
  asked++;                                          // ignore answers meant for the last screen
  document.body.className = screen === "" ? "home" : "";
  document.title = { "": "Chassis Code: premium cars, by generation", cars: "Cars", compare: "Compare", how: "How it works", ask: text }[screen] + (screen ? " | Chassis Code" : "");
  if (screen === "") home();
  else if (screen === "cars") browse();
  else if (screen === "car") carPage(rest[0], rest[1]);
  else if (screen === "compare") comparePage(text ? text.split(",") : picked);
  else if (screen === "ask") answers(text);
  else if (screen === "how") how();
  else missing();
  document.querySelectorAll(".top nav a").forEach((a) => (a.hash === `#/${screen}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  drawTray();
  if (!first) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

try {
  const reply = await fetch("data/cars.json");
  if (!reply.ok) throw new Error(reply.status);
  ({ cars, credits } = await reply.json());
  byTitle = new Map(cars.map((c) => [c.title, c]));
  byId = new Map(cars.map((c) => [c.id, c]));
  searchBox($("top-search"), { placeholder: "Search a car or ask a question" });
  const old = new URLSearchParams(location.search).get("q");      // links shared from the first version
  if (old && !location.hash) history.replaceState(null, "", `${location.pathname}#/ask/${encodeURIComponent(old)}`);
  addEventListener("hashchange", move);
  show(true);
} catch (error) {
  console.error(error);
  fill(el("p", { className: "loading" }, "The cars didn’t load. Check your connection and reload the page."));
}
