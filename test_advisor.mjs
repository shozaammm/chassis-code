// test_advisor.mjs: does each question go to the right place, and are the filters read correctly?
// Run: node test_advisor.mjs
import { readFileSync } from "node:fs";
import { readQuestion, shortlist, rivals, monthly, SORTS } from "./docs/advisor.js";

const { cars } = JSON.parse(readFileSync("docs/data/cars.json"));
const brands = [...new Set(cars.map((c) => c.brand))];
let failed = 0;
const check = (ok, text) => { if (!ok) { failed++; console.log("FAIL", text); } };

const BUYING = [
  ["SUV under 80 lakh with a big boot", { max: 80, body: "SUV", sort: "boot" }],
  ["best 7 seater SUV under 1.5 crore", { max: 150, body: "SUV", seats: 7 }],
  ["fastest electric car under 2 crore", { max: 200, fuel: "Electric", sort: "speed" }],
  ["cheapest BMW", { brands: ["BMW"], sort: "cheap" }],
  ["Mercedes SUV between 60 lakh and 1 crore", { min: 60, max: 100, body: "SUV" }],
  ["60 to 90 lakh sedan", { min: 60, max: 90, body: "Saloon, estate or hatch" }],
  ["my budget is 75 lakhs", { max: 75 }],
  ["most powerful German SUV", { body: "SUV", sort: "power" }],
  ["hybrid SUV below ₹1 crore", { max: 100, fuel: "Hybrid" }],
  ["which electric SUV has the biggest boot?", { fuel: "Electric", body: "SUV", sort: "boot" }],
  ["convertible under 1.2 cr", { max: 120, body: "Coupé or convertible" }],
  ["cars with at least 600 litres boot under 1 crore", { max: 100, boot: 600 }],
  ["quickest car under a crore", { max: 100, sort: "speed" }],
];
for (const [q, expect] of BUYING) {
  const want = readQuestion(q, brands);
  check(want, `not seen as a buying question: ${q}`);
  if (want) for (const [k, v] of Object.entries(expect)) check(JSON.stringify(want[k]) === JSON.stringify(v), `${q}: ${k} is ${want[k]}, expected ${v}`);
}
const facts = JSON.parse(readFileSync("tests_search.json"));
for (const { q } of facts) check(!readQuestion(q, brands), `should go to text search: ${q}`);

for (const [q] of BUYING) {
  const want = readQuestion(q, brands);
  if (!want) continue;
  const list = shortlist(cars, want);
  check(list.length || /convertible/.test(q), `no cars: ${q}`);
  check(list.every(({ car }) => car.india.low <= want.max && car.india.low >= want.min), `over budget: ${q}`);
  if (process.argv[2]) console.log(q, "=>", list.slice(0, 4).map(({ car, why, unsure }) => `${car.name} ${car.india.low}${why && ` (${why})`}${unsure ? " ?" : ""}`).join(", "), `[${list.length}]`);
}
check(Math.abs(monthly(80, 9, 5) - 1.6607) < 0.001, "loan sum: 80 lakh at 9% over 5 years should be about 1.66 lakh a month");
if (process.argv[2]) for (const id of ["bmw-x5-g05", "mercedes-benz-c-class-w206", "porsche-911-992", "volvo-xc60"]) console.log("rivals", id, rivals(cars, cars.find((c) => c.id === id)).map((c) => c.name).join(", "));
console.log(failed ? `${failed} failed` : `All passed: ${BUYING.length} buying questions, ${facts.length} fact questions`);
process.exit(failed ? 1 : 0);
