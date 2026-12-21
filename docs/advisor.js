// advisor.js: answers buying questions, like "7-seat SUV under 80 lakh with a big boot".
//
// Text search is the wrong tool for these: no passage says "under 80 lakh". The answer is
// in the price table. So each question is routed first:
//   a buying question  -> read out the filters, and filter the table (this file)
//   anything else      -> search the passages (worker.js)
// Plain rules, no AI, so the page can show exactly how it read the question.

export const lastNumber = (text, unit) => { const m = (text || "").match(new RegExp(`([\\d,.]+)\\s?${unit}`)); return m ? +m[1].replace(/,/g, "") : null; };
// The generation to show first: the one India sells, or the newest.
export const latest = (car) => car.india?.generation ?? car.generations.length - 1;

// Body type isn't always listed for a generation, so fall back to its siblings, then the article's first lines.
const KNOWN = { "toyota-land-cruiser": "SUV", "volvo-ex30": "SUV", "rolls-royce-ghost": "Saloon, estate or hatch" };
export function bodyOf(car) {
  if (KNOWN[car.id]) return KNOWN[car.id];
  for (const text of [car.generations[latest(car)].specs.Body, ...car.generations.map((g) => g.specs.Body), car.about]) {
    if (/SUV|sport utility|crossover|off-road/i.test(text)) return "SUV";
    if (/van\b|MPV/i.test(text)) return "MPV";
    if (/2-door|coup[eé]|convertible|roadster|sports? car|supercar|berlinetta|spyder/i.test((text || "").slice(0, text === car.about ? 400 : 14))) return "Coupé or convertible";
    if (/saloon|sedan|estate|wagon|hatch|liftback|executive/i.test(text)) return "Saloon, estate or hatch";
  }
  return "Coupé or convertible";
}
export const isElectric = (car) => { const s = car.generations[latest(car)].specs; return car.india?.fuel ? car.india.fuel === "Electric" : !s.Engines && !!s["Electric motor"]; };

const long = (c) => lastNumber(c.india.more.Length || c.generations[latest(c)].specs.Length, "mm");
const power = (c) => lastNumber(c.india.power, "hp"), sprint = (c) => lastNumber(c.india.more["0 to 100 km/h"], "s");
const seats = (c) => Math.max(0, ...(c.india.seats || "").match(/\d+/g)?.map(Number) || []);

const BODIES = [[/\b(suvs?|crossovers?|4x4)\b/, "SUV"], [/\b(sedans?|saloons?|estates?|hatchbacks?|hatch)\b/, "Saloon, estate or hatch"],
  [/\b(coupes?|convertibles?|cabriolets?|sports ?cars?|supercars?|roadsters?)\b/, "Coupé or convertible"], [/\b(mpvs?|vans?|people carriers?)\b/, "MPV"]];
const FUELS = [[/\b(electric|evs?)\b/, "Electric"], [/\bhybrids?\b/, "Hybrid"], [/\bdiesels?\b/, "Diesel"], [/\bpetrols?\b/, "Petrol"]];
export const SORTS = {
  boot: { say: "biggest boot first", read: (c) => c.india.boot, high: true, show: (v) => `${v} litres of boot` },
  speed: { say: "quickest first", read: sprint, show: (v) => `0 to 100 km/h in ${v} seconds`, tied: true },
  power: { say: "most powerful first", read: power, high: true, show: (v) => `${v} hp`, tied: true },
  cheap: { say: "cheapest first", read: (c) => c.india.low, show: () => "" },
};
const WANTS = [[/\b(boot|luggage|trunk)\b/, "boot"], [/\b(fast|fastest|quick|quickest)\b/, "speed"], [/\b(powerful|power|horsepower|bhp|hp)\b/, "power"], [/\b(cheap|cheapest|affordable|lowest price|least expensive)\b/, "cheap"]];

const NUMBER = "(?:rs\\.? ?|₹ ?|inr ?)?(\\d+(?:\\.\\d+)?) ?(crores?|cr|lakhs?|lacs?|l)?\\b";
const lakh = (n, unit, other) => +n * (/^c/.test(unit || other || "") ? 100 : 1);

/** Returns the filters a buying question asks for, or null if it isn't a buying question. */
export function readQuestion(question, brands = []) {
  const text = question.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/,/g, "").replace(/\ba crore\b/g, "1 crore");
  const want = { min: 0, max: Infinity };
  let m = text.match(new RegExp(`(?:between|from) ${NUMBER} (?:and|to|-) ${NUMBER}`)) || text.match(new RegExp(`${NUMBER} ?(?:to|-) ?${NUMBER}`));
  if (m && (m[2] || m[4])) { want.min = lakh(m[1], m[2], m[4]); want.max = lakh(m[3], m[4]); }
  else if ((m = text.match(new RegExp(`(?:under|below|within|less than|up to|upto|max(?:imum)?|budget(?: is| of)?|around|for) ${NUMBER}`))) && m[2]) want.max = lakh(m[1], m[2]);
  else if ((m = text.match(new RegExp(`(?:over|above|more than) ${NUMBER}`))) && m[2]) want.min = lakh(m[1], m[2]);
  const budget = want.min > 0 || want.max < Infinity;

  want.body = BODIES.find(([r]) => r.test(text))?.[1];
  want.fuel = FUELS.find(([r]) => r.test(text))?.[1];
  want.seats = +(text.match(/\b([4-8])[ -]?(?:seats?|seaters?)\b/)?.[1] || (/\b(seven|third row)\b/.test(text) ? 7 : 0));
  want.boot = +(text.match(/(\d{3}) ?(?:l|litres?|liters?)\b/)?.[1] || 0);
  want.brands = brands.filter((b) => new RegExp(`\\b${b.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace("mercedes-benz", "(mercedes|merc)")}\\b`).test(text));
  if (/\bgerman\b/.test(text)) want.brands = ["Audi", "BMW", "Mercedes-Benz", "Porsche", "Volkswagen"];
  want.sort = WANTS.find(([r]) => r.test(text))?.[1] || (want.boot ? "boot" : "");

  // Facts about one car or about history belong to text search, even if they say "most powerful".
  const history = /^(how|where|what)\b|\b(why|when|engine|cylinder|first|ever|world|production|built|made|record|generation|won)\b|\b(19|20)\d\d\b|\b[a-z]{1,2}\d{1,3}\b/.test(text);
  const kinds = [want.body, want.fuel, want.seats, want.brands.length].filter(Boolean).length;
  const shopping = /\b(best|good|buy|cheapest|fastest|quickest|biggest|most|which|recommend|suggest|big|want|need)\b/.test(text) || /^\D*\b(suvs|cars|evs|sedans)\b/.test(text);
  return budget || (!history && shopping && ((want.sort && (kinds || /\bcars?\b/.test(text))) || (kinds > 1))) || (!history && want.seats && kinds) ? want : null;
}

/** Cars on sale in India that fit, best first. */
export function shortlist(cars, want) {
  const fits = cars.filter((c) => c.india && c.india.low >= want.min && c.india.low <= want.max
    && (!want.body || bodyOf(c) === want.body) && (!want.fuel || (want.fuel === "Electric" ? isElectric(c) : (c.india.fuel || "").includes(want.fuel)))
    && (!want.seats || seats(c) >= want.seats) && (!want.boot || c.india.boot >= want.boot) && (!want.brands?.length || want.brands.includes(c.brand)));
  const sort = SORTS[want.sort];
  // A car's power figure may be for a version that costs more than the budget. Those cars go last.
  const unsure = (c) => !!sort?.tied && c.india.high > want.max;
  const group = (c) => (sort && sort.read(c) == null ? 2 : unsure(c) ? 1 : 0);
  const order = (a, b) => (sort ? (sort.high ? sort.read(b) - sort.read(a) : sort.read(a) - sort.read(b)) : want.max < Infinity ? b.india.low - a.india.low : a.india.low - b.india.low);
  return fits.sort((a, b) => group(a) - group(b) || order(a, b) || a.india.low - b.india.low)
    .map((car) => ({ car, why: sort && sort.read(car) != null && !unsure(car) ? sort.show(sort.read(car)) : "", unsure: unsure(car) && sort.read(car) != null }));
}

/** Cars somebody looking at this one would also look at: same shape, similar price, similar power. */
export function rivals(cars, car, count = 3) {
  if (!car.india) return [];
  const far = (a, b) => (a && b ? Math.abs(Math.log(a / b)) : 0.5);
  return cars.filter((c) => c !== car && c.india && bodyOf(c) === bodyOf(car) && c.brand !== car.brand)
    .map((c) => ({ c, d: far(c.india.low, car.india.low) * 3 + far(power(c), power(car)) + Math.min(far(long(c), long(car)), 0.2) * 6 + (isElectric(c) !== isElectric(car)) * 0.4 }))
    .filter(({ c }) => far(c.india.low, car.india.low) < 0.5).sort((a, b) => a.d - b.d).slice(0, count).map(({ c }) => c);
}

/** Monthly loan payment. All amounts in lakh. */
export function monthly(loan, yearlyRate, years) {
  const r = yearlyRate / 1200, n = years * 12;
  return r ? (loan * r) / (1 - (1 + r) ** -n) : loan / n;
}
