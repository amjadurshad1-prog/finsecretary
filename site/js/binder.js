// ICE mode: the family handoff sheet. Passwords are never written to it. References show
// their last four characters unless the person printing it asks for them in full.
import { CATEGORIES, DOC_STATUS, DOC_TYPES, money, monthly, niceDay, round2 } from "./calc.js";

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const maskRef = (ref) => { const s = String(ref || ""); return !s ? "Not recorded" : s.length <= 4 ? "••••" : `•••• ${s.slice(-4)}`; };

export function binderModel(state, { fullRefs = false, now = new Date() } = {}) {
  const ref = (v) => (fullRefs ? String(v || "Not recorded") : maskRef(v));
  const row = (b) => ({
    what: CATEGORIES[b.category] || "Bill", provider: b.provider, amount: `${money(b.amount)} ${b.cycle}`, due: b.dueDay ? `Day ${b.dueDay}` : "Not set",
    ref: ref(b.accountRef), renewal: b.renewal ? niceDay(b.renewal) : "No end date", where: b.location || "Not recorded",
  });
  const bills = state.bills || [], manual = bills.filter((b) => !b.autopay), auto = bills.filter((b) => b.autopay);
  return {
    household: state.household || "Our household", made: new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(now), demo: !!state.demo, fullRefs,
    manual: manual.map(row), auto: auto.map(row), manualTotal: money(round2(manual.reduce((s, b) => s + monthly(b), 0))),
    documents: (state.documents || []).map((d) => ({
      what: DOC_TYPES[d.type] || "Document", who: d.holder || "Household", ref: ref(d.number), renewal: niceDay(d.expires),
      status: DOC_STATUS[d.status] || DOC_STATUS.todo, where: d.location || "Not recorded",
    })),
    contacts: (state.contacts || []).map((c) => ({ name: c.name, role: c.role, phone: c.phone })),
  };
}

const table = (heads, rows) => (rows.length
  ? `<table><thead><tr>${heads.map(([h]) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${heads.map(([h, k]) => `<td data-h="${esc(h)}">${esc(r[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`
  : "<p>None recorded.</p>");
const BILL = [["Bill", "what"], ["Provider", "provider"], ["Amount", "amount"], ["Due", "due"], ["Reference", "ref"], ["Renews", "renewal"], ["Where the paper is", "where"]];
const DOC = [["Document", "what"], ["Person", "who"], ["Reference", "ref"], ["Expires", "renewal"], ["Renewal", "status"], ["Original is kept in", "where"]];

export function binderHtml(m) {
  return `<header><h1>If something happens: ${esc(m.household)}</h1><p>Made on ${esc(m.made)}.${m.demo ? " <strong>Made-up demo family.</strong>" : ""} Keep this where the people you trust can find it.</p></header>
<section><h2>1. Pay these by hand (${esc(m.manualTotal)} a month)</h2><p>Nobody else will pay these. Start here.</p>${table(BILL, m.manual)}</section>
<section><h2>2. These pay themselves</h2><p>Make sure the account they draw from stays funded.</p>${table(BILL, m.auto)}</section>
<section><h2>3. Documents and where the originals are</h2>${table(DOC, m.documents)}</section>
<section><h2>4. People to call</h2>${table([["Name", "name"], ["Role", "role"], ["Phone", "phone"]], m.contacts)}</section>
<footer><p>${m.fullRefs ? "References are shown in full: store this sheet safely." : "References show their last four characters only."} Passwords are never printed. They stay in the encrypted vault.</p></footer>`;
}
export function binderFile(m) {
  const css = "body{font:14px/1.5 system-ui,sans-serif;max-width:980px;margin:24px auto;padding:0 16px;color:#111}h1{font-size:24px}h2{font-size:17px;margin:24px 0 4px}table{border-collapse:collapse;width:100%;margin-top:8px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f1f4f8}footer{margin-top:24px;color:#444}";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Emergency binder</title><style>${css}</style></head><body>${binderHtml(m)}</body></html>`;
}
