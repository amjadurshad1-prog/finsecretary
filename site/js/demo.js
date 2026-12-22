// A made-up family for judges and first-time visitors. Every name, number and provider is
// invented. Dates are relative to today, so the radar always has something to show.
import { CATEGORIES, DOC_TYPES, addDays, iso } from "./calc.js";
import { LIB_CATS, LIB_TYPES, classify } from "./library.js";
import { BUDGET_CATS, TAX_TAGS } from "./budget.js";

export function demoFamily(today = iso(new Date())) {
  const d = (n) => addDays(today, n);
  const bill = (id, category, provider, amount, autopay, renewal, accountRef, location, dueDay, extra = {}) => ({
    id, category, provider, amount, cycle: "monthly", autopay, renewal, accountRef, location, dueDay, notes: "", portalUser: "", portalPassword: "", ...extra,
  });
  return {
    demo: true,
    household: "The Okafor-Lindqvist family",
    bills: [
      bill("bill_1", "electricity", "Juniper Valley Power", 142.37, true, d(24), "JVP-4471-908823", "Green binder, tab 1", 12, { portalUser: "amara.okafor@demo-family.example", portalPassword: "Kettle-Harbour-92" }),
      bill("bill_2", "internet", "Larkspur Fibre", 94.99, true, d(41), "LF-77120934", "Green binder, tab 2", 3, { portalUser: "nils.lindqvist@demo-family.example", portalPassword: "Paper!Moose7714" }),
      bill("bill_3", "mobile", "Tamarack Wireless", 118.2, false, d(73), "TW 555 0142 88", "Filing box, phone folder", 18, { notes: "Four lines. Tove's line must keep its number.", payUrl: "https://pay.tamarack-wireless.example/" }),
      bill("bill_4", "auto_insurance", "Copperfield Mutual", 187.5, true, d(55), "CM-AUTO-3390217", "Glovebox and fire safe", 1),
      bill("bill_5", "home_insurance", "Copperfield Mutual", 131.25, true, d(128), "CM-HOME-3390218", "Fire safe, blue envelope", 1),
      bill("bill_6", "housing", "Alder Street Credit Union", 1840, true, "", "ASCU-MTG-20417", "Fire safe, red folder", 1),
      bill("bill_7", "water", "Wren Hollow Township", 58.4, false, "", "WHT-009913", "Kitchen drawer, left side", 27, { cycle: "bi-monthly", payUrl: "https://pay.wren-hollow.example/" }),
      bill("bill_8", "gas", "Prairie Lantern Gas", 76.1, false, d(88), "PLG-610-44872", "Green binder, tab 3", 21, { payUrl: "https://my.prairie-lantern.example/pay", paid: [today.slice(0, 7)] }),
    ],
    documents: [
      { id: "doc_1", type: "passport", holder: "Amara Okafor", number: "XK4820917", expires: d(82), status: "todo", location: "Fire safe, top shelf" },
      { id: "doc_2", type: "drivers_license", holder: "Nils Lindqvist", number: "L4471-90382-60115", expires: d(19), status: "started", location: "Nils's wallet" },
      { id: "doc_3", type: "health_card", holder: "Tove Okafor-Lindqvist", number: "8842-119-307", expires: d(46), status: "todo", location: "Kitchen drawer, card pouch" },
      { id: "doc_4", type: "warranty", holder: "", number: "HP-FURN-88213", expires: d(64), status: "todo", location: "Green binder, tab 6" },
      { id: "doc_5", type: "insurance_policy", holder: "", number: "CM-HOME-3390218", expires: d(128), status: "todo", location: "Fire safe, blue envelope" },
      { id: "doc_6", type: "passport", holder: "Tove Okafor-Lindqvist", number: "XK5117264", expires: d(-6), status: "submitted", location: "Passport office" },
    ],
    // Hillcrest Grocer is where they usually shop. The other two are the fictional grocer sites.
    groceries: [
      { id: "buy_1", item: "butter_454g", name: "Butter, 454 g", store: "Hillcrest Grocer", price: 6.99, qty: 1, date: d(-1), seen: { store: "Maple Basket Market", price: 4.99, date: d(-1) } },
      { id: "buy_2", item: "milk_4l", name: "Milk, 4 L", store: "Hillcrest Grocer", price: 6.79, qty: 2, date: d(-1) },
      { id: "buy_3", item: "bread_675g", name: "Sliced bread, 675 g", store: "Hillcrest Grocer", price: 3.49, qty: 1, date: d(-1) },
      { id: "buy_4", item: "eggs_12", name: "Eggs, large, dozen", store: "Maple Basket Market", price: 3.99, qty: 1, date: d(-8) },
      { id: "buy_5", item: "eggs_12", name: "Eggs, large, dozen", store: "Hillcrest Grocer", price: 5.29, qty: 2, date: d(-4) },
      { id: "buy_6", item: "bananas_1lb", name: "Bananas, 1 lb", store: "Cornerstone Pantry", price: 0.59, qty: 3, date: d(-4) },
      { id: "buy_7", item: "chicken_breast_1kg", name: "Chicken breast, 1 kg", store: "Cornerstone Pantry", price: 13.49, qty: 1, date: d(-6) },
      { id: "buy_8", item: "coffee_925g", name: "Ground coffee, 925 g", store: "Hillcrest Grocer", price: 13.99, qty: 1, date: d(-11) },
      { id: "buy_9", item: "toilet_paper_12", name: "Toilet paper, 12 double rolls", store: "Hillcrest Grocer", price: 10.99, qty: 1, date: d(-13), seen: { store: "Cornerstone Pantry", price: 7.99, date: d(-13) } },
    ],
    groceryQuotes: [],
    income: [
      { id: "inc_1", source: "Salary, Amara", amount: 3920, cycle: "monthly", owner: "Amara Okafor" },
      { id: "inc_2", source: "Salary, Nils", amount: 1840, cycle: "bi-monthly", owner: "Nils Lindqvist" },
    ],
    budgets: { housing: 1900, utilities: 300, phone_internet: 230, insurance: 330, groceries: 650, dining: 220, transport: 380, health: 150, childcare: 450, shopping: 250 },
    expenses: demoExpenses(today),
    library: demoLibrary(today),
    logins: [
      { id: "login_1", name: "Alder Street Credit Union online banking", url: "https://online.alder-street-cu.example/", user: "amara.okafor.ascu", password: "Tidepool-Lantern-55", note: "Mortgage is paid from here" },
      { id: "login_2", name: "Township water portal", url: "https://pay.wren-hollow.example/", user: "okafor-lindqvist", password: "Birch.Canoe.4410", note: "" },
    ],
    contacts: [
      { name: "Ingrid Lindqvist", role: "Nils's sister, has the safe key", phone: "555-0117" },
      { name: "Dele Okafor", role: "Power of attorney", phone: "555-0163" },
    ],
  };
}

export const emptyVault = () => ({ demo: false, household: "Our household", bills: [], documents: [], groceries: [], groceryQuotes: [], contacts: [], income: [], expenses: [], budgets: {}, logins: [] });

/** A made-up Documents folder, so the demo shows sorting, the location map and the tax pack. */
function demoLibrary(today) {
  const y = Number(today.slice(0, 4)), people = [{ name: "Amara Okafor", first: "Amara" }, { name: "Nils Lindqvist", first: "Nils" }, { name: "Tove Okafor-Lindqvist", first: "Tove" }];
  const names = [
    ["ID", "Passport - Amara Okafor.pdf"], ["ID", "Nils drivers licence front and back.jpg"], ["ID", "Health card Tove.jpg"], ["ID", "Birth certificate Tove.pdf"],
    ["Work/Amara", `Amara pay stub ${y}-10.pdf`], ["Work/Amara", `Amara pay stub ${y}-11.pdf`], ["Work/Nils", `Nils payslip ${y}-11.pdf`],
    ["Tax", `T4 ${y - 1} Amara.pdf`], ["Tax", `Tax return ${y - 1} family.pdf`], ["Tax", `RRSP contribution receipt ${y}.pdf`],
    ["House", "Mortgage renewal 2024.pdf"], ["House", `Home insurance policy ${y}.pdf`], ["Car", "Auto insurance pink slip.pdf"],
    ["Receipts", `Dental receipt Feb ${y}.pdf`], ["Receipts", `Daycare receipt ${y}.pdf`], ["Manuals", "Fridge warranty.pdf"], ["Phone uploads", "IMG_2231.jpg"],
  ];
  return {
    folders: [{ id: "fold_demo", name: "Documents", added: today, scanned: today, count: names.length, demo: true }],
    files: names.map(([path, name], i) => ({ id: `lf_demo_${i + 1}`, folder: "fold_demo", path, name, size: 180000 + i * 7919, modified: today, demo: true, words: "", ...classify(name, "", people) })),
  };
}

/** A year of made-up one-off spending, some kept as tax records with a receipt. */
function demoExpenses(today) {
  const year = today.slice(0, 4), now = Number(today.slice(5, 7)), day = Number(today.slice(8, 10)), out = [];
  const add = (m, dd, payee, amount, category, tax = "", note = "", receipt = false) => {
    if (m > now || (m === now && dd > day)) return;
    const id = `exp_${out.length + 1}`, date = `${year}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    out.push({ id, payee, amount, date, category, tax, note, files: receipt ? [{ id: `file_demo_${id}`, name: `${payee.replace(/[^\w]+/g, "-").toLowerCase()}-${date}.pdf`, type: "application/pdf", size: 900, added: date, demo: true }] : [] });
  };
  for (let m = 1; m <= 12; m++) {
    add(m, 6, "Little Acorn Daycare", 450, "childcare", "childcare", "Tove, monthly fee", true);
    add(m, 9, "Fuel", 140 + (m % 3) * 22, "transport");
    add(m, 20, "Eating out", 120 + (m % 4) * 41, "dining");
  }
  add(2, 14, "Brightside Dental", 320, "health", "medical", "Cleaning and X-rays", true);
  add(4, 2, "Riverbend Food Bank", 150, "gifts", "donation", "", true);
  add(5, 22, "Northway Pharmacy", 86.4, "health", "medical", "Prescription", true);
  add(7, 11, "Lakeshore cabin", 640, "travel");
  add(9, 3, "School supplies", 212.75, "childcare");
  add(10, 18, "Desk and chair for home office", 389, "shopping", "home_office", "Nils works from home two days a week", true);
  add(11, 29, "Riverbend Food Bank", 200, "gifts", "donation", "", true);
  add(12, 2, "Winter tyres", 780, "transport");
  add(12, 12, "Brightside Dental", 410, "health", "medical", "Filling", true);
  return out;
}

/** A small, valid PDF so demo receipts open like real ones. */
export function demoReceipt(lines) {
  const text = lines.map((l, i) => `BT /F1 ${i ? 11 : 15} Tf 56 ${760 - i * 22} Td (${String(l).replace(/[()\\]/g, "")}) Tj ET`).join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let pdf = "%PDF-1.4\n"; const at = [];
  objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return btoa(pdf);
}


// Words that are everyday English as well as names. Alone they identify nobody, and blocking
// them would stop ordinary sentences ("Will my bill go up?"). Full names stay protected.
const EVERYDAY = new Set("will bill may mark grace hope faith joy rose art june april august frank dean chase miles page summer sunny rich drew pat sue gene ray guy dawn iris ivy lily violet heather holly amber ruby pearl crystal price best young long short king baker cook green brown black white gray grey stone wood hill lake rivers west north day may ward bond cash banks fields wells the and van von der del los las".split(" "));
const COMMON = new Set([...Object.keys(CATEGORIES), ...Object.values(CATEGORIES), ...Object.values(DOC_TYPES), ...Object.values(BUDGET_CATS), ...Object.values(TAX_TAGS), ...Object.values(LIB_CATS), ...LIB_TYPES.map((t) => `${t.name} ${t.words}`), "documents my documents scans scan downloads desktop pictures photos files papers fuel gas eating out dining school supplies salary wages pay work receipts groceries shopping travel cabin tyres tires winter summer"].flatMap((t) => t.toLowerCase().split(/[^a-z]+/)).concat("phone cell power energy home house office safe drawer desk binder folder wallet box kitchen vault bank doctor lawyer friend family neighbour neighbor sister brother mother father parent son daughter wife husband partner company plan policy account".split(" ")));
const ordinary = (value) => String(value).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((w) => COMMON.has(w));

/** Everything in the vault that must not leave the device, with what to call it. */
export function protectedValues(state) {
  if (!state) return [];
  const out = [];
  const seen = new Set();
  const add = (label, value, mask = label) => { if (value && !seen.has(value) && (label === "password" || !ordinary(value))) { seen.add(value); out.push({ label, value, mask }); } };
  const person = (name) => { add("person's name", name); for (const part of String(name || "").split(/[\s-]+/)) if (!EVERYDAY.has(part.toLowerCase())) add("person's name", part); };
  add("household name", state.household === "Our household" ? "" : state.household);
  for (const b of state.bills || []) {
    add("provider name", b.provider, `${b.category.replace(/_/g, " ")} provider, ${b.id}`);
    add("account reference", b.accountRef);
    add("portal user name", b.portalUser);
    add("password", b.portalPassword);
    add("storage location", b.location);
    add("private note", b.notes);
  }
  for (const d of state.documents || []) {
    person(d.holder);
    add("document number", d.number);
    add("storage location", d.location);
  }
  for (const c of state.contacts || []) { person(c.name); add("contact's role", c.role); add("phone number", c.phone); }
  for (const l of state.logins || []) { add("login name", l.name); add("portal user name", l.user); add("password", l.password); add("private note", l.note); }
  for (const e of state.expenses || []) { add("payee", e.payee); add("private note", e.note); }
  for (const i of state.income || []) { add("income source", i.source); person(i.owner); }
  for (const f of state.library?.folders || []) add("folder name", f.name);
  return out;
}
