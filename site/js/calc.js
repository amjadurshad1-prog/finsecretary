// All money and date rules. Plain functions with no page, clock or network of their own,
// so the page, the assistant and the tests share one set of answers.
export const CATEGORIES = {
  electricity: "Electricity", gas: "Natural gas", water: "Water", internet: "Internet", mobile: "Mobile",
  tv: "TV and streaming", home_insurance: "Home insurance", auto_insurance: "Auto insurance",
  life_insurance: "Life insurance", housing: "Mortgage or rent", other: "Other",
};
export const SHOPPABLE = ["electricity", "gas", "internet", "mobile", "tv", "home_insurance", "auto_insurance", "life_insurance"];
export const CYCLES = { monthly: 1, "bi-monthly": 1 / 2, quarterly: 1 / 3, yearly: 1 / 12, weekly: 52 / 12 };
export const DOC_TYPES = {
  passport: "Passport", drivers_license: "Driver's licence", health_card: "Health card",
  warranty: "Warranty", insurance_policy: "Insurance policy", other: "Other document",
};
export const DOC_STATUS = { todo: "Not started", started: "Renewal started", submitted: "Submitted", renewed: "Renewed" };

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const money = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0);
export const money0 = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n || 0);

export const monthly = (bill) => round2((Number(bill.amount) || 0) * (CYCLES[bill.cycle] ?? 1));

export function iso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
/** Parse YYYY-MM-DD, refusing days that do not exist such as 2026-02-30. */
export function parseDay(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ""));
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(utc).toISOString().slice(0, 10) === text ? utc : null;
}
export function daysUntil(day, today = iso(new Date())) {
  const a = parseDay(day), b = parseDay(today);
  return a === null || b === null ? null : Math.round((a - b) / 86400000);
}
export function addDays(day, n) {
  const start = parseDay(day);
  return start === null ? null : new Date(start + n * 86400000).toISOString().slice(0, 10);
}
export function niceDay(day) {
  const t = parseDay(day);
  return t === null ? "No date" : new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(t);
}

/** overdue | 30 | 60 | 90 | later | null */
export function band(days) {
  if (days === null) return null;
  if (days < 0) return "overdue";
  return days <= 30 ? "30" : days <= 60 ? "60" : days <= 90 ? "90" : "later";
}

/** Every dated thing: documents that are not renewed yet, and bill contracts that end. */
export function renewals(state, today = iso(new Date())) {
  const rows = [];
  for (const d of state.documents || []) {
    if (d.status === "renewed" || parseDay(d.expires) === null) continue;
    rows.push({ kind: "document", id: d.id, type: d.type, label: DOC_TYPES[d.type] || "Document", holder: d.holder, date: d.expires, status: d.status || "todo" });
  }
  for (const b of state.bills || []) {
    if (parseDay(b.renewal) === null) continue;
    rows.push({ kind: "bill", id: b.id, type: b.category, label: `${CATEGORIES[b.category] || "Bill"} contract`, holder: "", date: b.renewal, status: b.switch ? "started" : "todo" });
  }
  return rows.map((r) => { const days = daysUntil(r.date, today); return { ...r, days, band: band(days) }; })
    .sort((a, b) => a.days - b.days);
}

/** First-year saving: twelve months at each price, less any joining fee. Uses the exact bill. */
export function firstYearSaving(bill, offer) {
  return round2((monthly(bill) - offer.monthly) * 12 - (offer.setup_fee || 0));
}

/** The best saving found for each bill: the switch the household chose, else the best quote. */
export function savings(state) {
  let found = 0, chosen = 0, shopped = 0;
  for (const b of state.bills || []) {
    if (b.switch) { found += b.switch.saving; chosen += b.switch.saving; shopped++; continue; }
    if (b.quotes?.offers?.length) { shopped++; found += Math.max(0, ...b.quotes.offers.map((o) => firstYearSaving(b, o))); }
  }
  return { found: round2(found), chosen: round2(chosen), shopped };
}

export function kpis(state, today) {
  const bills = state.bills || [];
  const total = round2(bills.reduce((s, b) => s + monthly(b), 0));
  const auto = round2(bills.filter((b) => b.autopay).reduce((s, b) => s + monthly(b), 0));
  const soon = renewals(state, today);
  const count = (name) => soon.filter((r) => r.band === name).length;
  return {
    total, auto, manual: round2(total - auto), autoCount: bills.filter((b) => b.autopay).length,
    manualCount: bills.filter((b) => !b.autopay).length, billCount: bills.length,
    renewals: { overdue: count("overdue"), 30: count("30"), 60: count("60"), 90: count("90") },
    savings: savings(state),
    shoppable: bills.filter((b) => SHOPPABLE.includes(b.category) && !b.quotes && !b.switch).length,
  };
}

/** Plain findings worked out by rules. This is the copilot's offline mode. */
export function insights(state, today) {
  const k = kpis(state, today), out = [];
  for (const r of renewals(state, today)) {
    if (r.band === "overdue") out.push({ level: "high", tier: "now", text: `${r.label} passed its date ${-r.days} day${r.days === -1 ? "" : "s"} ago.`, view: "radar" });
    else if (r.band === "30") out.push({ level: "high", tier: r.days <= 14 ? "week" : "plan", text: `${r.label} runs out in ${r.days} day${r.days === 1 ? "" : "s"} (${niceDay(r.date)}).`, view: "radar" });
    if (r.kind === "document" && r.type === "passport" && r.days > 30 && r.days < 183) {
      out.push({ level: "medium", tier: "plan", text: `A passport has under six months left. Many countries refuse entry below six months, so check before booking travel.`, view: "radar" });
    }
  }
  for (const b of state.bills || []) {
    const days = daysUntil(b.renewal, today);
    if (b.autopay && SHOPPABLE.includes(b.category) && days !== null && days >= 0 && days <= 60 && !b.switch) {
      out.push({ level: "medium", tier: "plan", text: `${CATEGORIES[b.category]} is on autopay and its contract ends in ${days} days. It may renew at a new price without asking you.`, view: "mesh", bill: b.id });
    }
  }
  if (k.manualCount) out.push({ level: "low", tier: "plan", text: `${k.manualCount} bill${k.manualCount === 1 ? " needs" : "s need"} someone to pay by hand (${money(k.manual)} a month). These are the ones missed first in an emergency.`, view: "binder" });
  if (k.savings.shopped) out.push({ level: "low", tier: "save", text: `Quotes so far show ${money0(k.savings.found)} in first-year savings across ${k.savings.shopped} bill${k.savings.shopped === 1 ? "" : "s"}.`, view: "mesh" });
  if (k.shoppable) out.push({ level: "low", tier: "save", text: `${k.shoppable} bill${k.shoppable === 1 ? " has" : "s have"} not been shopped yet.`, view: "mesh" });
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
