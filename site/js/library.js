// Sorting a family's own files into kinds of document, from the file name and the text inside.
// Plain functions with no page and no network: the files never leave the device.

export const LIB_CATS = {
  id: "ID and travel", income: "Income and pay", tax: "Tax", home: "Home", insurance: "Insurance", medical: "Medical",
  school: "School and kids", bills: "Bills and receipts", warranty: "Warranties and manuals", vehicle: "Vehicle", other: "Needs a look",
};

/** Kinds of document, most specific first. `words` are extra search words, so "salary slip" finds a pay stub. */
export const LIB_TYPES = [
  { type: "passport", cat: "id", name: "Passport", re: /pass ?port/, words: "travel id" },
  { type: "drivers_license", cat: "id", name: "Driver's licence", re: /driv(er|ing)'?s? ?licen[cs]e|\bdl\b|driver licen[cs]e/, words: "licence license driving id" },
  { type: "health_card", cat: "id", name: "Health card", re: /health ?card|ohip|medicare card|care ?card/, words: "id health" },
  { type: "birth_certificate", cat: "id", name: "Birth certificate", re: /birth ?cert/, words: "id certificate" },
  { type: "residency", cat: "id", name: "PR card or citizenship", re: /\bpr ?card|permanent resident|citizenship|green ?card|naturali[sz]ation/, words: "id immigration" },
  { type: "marriage", cat: "id", name: "Marriage certificate", re: /marriage ?cert/, words: "certificate" },
  { type: "pay_stub", cat: "income", name: "Pay stub", re: /pay ?stub|pay ?slip|salary ?slip|pay ?statement|earnings ?statement|pay ?advice|wage ?slip/, words: "salary slip payslip paycheque paycheck pay stub income" },
  { type: "tax_slip", cat: "income", name: "Tax slip (T4, W-2)", re: /\bt4a?\b|\bt5\b|\bw-?2\b|\b1099\b|\brl-?1\b|record of employment|\broe\b/, words: "tax slip t4 w2 income" },
  { type: "employment", cat: "income", name: "Employment letter", re: /offer letter|employment (letter|contract)|letter of employment/, words: "job work" },
  { type: "assessment", cat: "tax", name: "Notice of assessment", re: /notice of assessment|\bnoa\b|reassessment/, words: "tax cra irs" },
  { type: "tax_return", cat: "tax", name: "Tax return", re: /tax ?return|\bt1\b|\b1040\b|income tax|\btax\b/, words: "tax return filing" },
  { type: "rrsp", cat: "tax", name: "Retirement or savings receipt", re: /\brrsp\b|\btfsa\b|\bresp\b|\b401k\b|\bira\b|contribution receipt/, words: "tax savings retirement" },
  { type: "mortgage", cat: "home", name: "Mortgage or lease", re: /mortgage|\blease\b|rental agreement|tenancy/, words: "home house rent" },
  { type: "property_tax", cat: "home", name: "Property tax", re: /property ?tax/, words: "home house tax" },
  { type: "deed", cat: "home", name: "Deed or title", re: /\bdeed\b|land title|title deed/, words: "home house" },
  { type: "vehicle", cat: "vehicle", name: "Vehicle ownership", re: /ownership|registration|\bvin\b|vehicle permit/, words: "car auto" },
  { type: "insurance", cat: "insurance", name: "Insurance policy", re: /insurance|\bpolicy\b|pink ?slip|liability card|coverage/, words: "insurance policy" },
  { type: "prescription", cat: "medical", name: "Prescription", re: /prescription|\brx\b|pharmacy/, words: "medical health" },
  { type: "vaccination", cat: "medical", name: "Vaccination record", re: /vaccin|immuni[sz]/, words: "medical health" },
  { type: "medical", cat: "medical", name: "Medical record or receipt", re: /medical|dental|dentist|clinic|hospital|physio|optometr|lab result/, words: "medical health doctor" },
  { type: "report_card", cat: "school", name: "Report card", re: /report ?card|transcript|diploma/, words: "school kids" },
  { type: "school", cat: "school", name: "School or daycare", re: /school|daycare|day care|tuition|camp\b|childcare/, words: "school kids children" },
  { type: "warranty", cat: "warranty", name: "Warranty or manual", re: /warrant|manual|user guide|guarantee/, words: "warranty manual" },
  { type: "receipt", cat: "bills", name: "Receipt", re: /receipt/, words: "receipt" },
  { type: "bill", cat: "bills", name: "Bill or statement", re: /invoice|\bbill\b|statement|utility|hydro|electric|internet|phone/, words: "bill invoice" },
];
export const TYPE = Object.fromEntries(LIB_TYPES.map((t) => [t.type, t]));

const clean = (s) => String(s || "").toLowerCase().replace(/[_\-.\s]+/g, " ");

/** The year a document is about: from the name first, then the text. */
export function yearOf(name, text = "") {
  const pick = (s) => { const m = clean(s).match(/\b(19[89]\d|20[0-4]\d)\b/g); return m ? Math.max(...m.map(Number)) : null; };
  return pick(name) || pick(String(text).slice(0, 2000));
}

/** Whose document it is, from the household's own names. */
export function personOf(name, text, people) {
  const hay = ` ${clean(name)} ${clean(String(text).slice(0, 2000))} `;
  return people.find((p) => p.first.length > 2 && hay.includes(` ${p.first.toLowerCase()} `))?.name || "";
}

/** Sort one file. The name decides first; text inside decides only when the name says nothing. */
export function classify(name, text = "", people = []) {
  const n = clean(name.replace(/\.[a-z0-9]{2,5}$/i, "")), t = clean(String(text).slice(0, 4000));
  const hit = LIB_TYPES.find((x) => x.re.test(n)) || (t ? LIB_TYPES.find((x) => x.re.test(t)) : null);
  return { type: hit?.type || "", cat: hit?.cat || "other", year: yearOf(name, text), person: personOf(name, text, people) };
}

/** Everyone the vault knows by name, for matching files to people. */
export function householdPeople(state) {
  const names = new Set();
  for (const d of state.documents || []) if (d.holder) names.add(d.holder);
  for (const i of state.income || []) if (i.owner) names.add(i.owner);
  return [...names].map((name) => ({ name, first: name.split(/\s+/)[0] }));
}

/** Words a search can match for one indexed file. */
export const fileHay = (f) => [f.name, f.path, LIB_CATS[f.cat], TYPE[f.type]?.name, TYPE[f.type]?.words, f.person, f.year, f.words].filter(Boolean).join(" ");

/** What a family is expected to keep, and whether a digital copy was found. */
export function locationMap(state, today = new Date()) {
  const files = state.library?.files || [], year = today.getFullYear(), rows = [];
  const find = (pred) => files.filter(pred).sort((a, b) => (b.year || 0) - (a.year || 0) || String(b.modified).localeCompare(String(a.modified)));
  const DOC_TO_TYPE = { passport: "passport", drivers_license: "drivers_license", health_card: "health_card" };
  for (const d of state.documents || []) {
    const type = DOC_TO_TYPE[d.type];
    if (!type) continue;
    const first = (d.holder || "").split(/\s+/)[0];
    const digital = find((f) => f.type === type && (!first || f.person === d.holder || clean(f.name).includes(first.toLowerCase())));
    rows.push({ group: "id", label: `${TYPE[type].name}${d.holder ? `, ${d.holder}` : ""}`, files: digital, paper: d.location || "", need: true });
  }
  for (const i of state.income || []) {
    if (!i.owner) continue;
    const first = i.owner.split(/\s+/)[0].toLowerCase();
    const mine = (f) => f.person === i.owner || clean(f.name).includes(first);
    rows.push({ group: "income", label: `Pay stubs ${year}, ${i.owner}`, files: find((f) => f.type === "pay_stub" && f.year === year && mine(f)), paper: "", need: true });
    rows.push({ group: "income", label: `Tax slip ${year - 1}, ${i.owner}`, files: find((f) => f.type === "tax_slip" && f.year === year - 1 && mine(f)), paper: "", need: true });
  }
  rows.push({ group: "tax", label: `Tax return ${year - 1}`, files: find((f) => f.type === "tax_return" && f.year === year - 1), paper: "", need: true });
  rows.push({ group: "tax", label: `Notice of assessment ${year - 1}`, files: find((f) => f.type === "assessment" && f.year === year - 1), paper: "", need: true });
  const bill = (cat) => (state.bills || []).find((b) => b.category === cat);
  const housing = bill("housing");
  rows.push({ group: "home", label: "Mortgage or lease", files: find((f) => f.type === "mortgage"), paper: housing?.location || "", need: !!housing });
  for (const cat of ["home_insurance", "auto_insurance"]) {
    const b = bill(cat);
    if (b) rows.push({ group: "insurance", label: cat === "home_insurance" ? "Home insurance policy" : "Auto insurance policy", files: find((f) => f.type === "insurance" && clean(`${f.name} ${f.words}`).includes(cat === "home_insurance" ? "home" : "auto")), paper: b.location || "", need: true });
  }
  return rows.map((r) => ({ ...r, missing: r.need && !r.files.length }));
}

/** Everything for one tax year: income and tax files found in the folders. */
export const taxFiles = (state, year) => (state.library?.files || []).filter((f) => (f.cat === "income" || f.cat === "tax" || (f.cat === "medical" && f.type !== "vaccination") || f.type === "receipt") && f.year === year);
