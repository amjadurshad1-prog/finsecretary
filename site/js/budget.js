// Budget, income, expenses, bill due dates and the year-end record. Plain functions with no
// page or network, so the page, the agents and the tests share one set of answers.
import { CYCLES, iso, monthly, round2 } from "./calc.js";

export const BUDGET_CATS = {
  housing: "Housing", utilities: "Utilities", phone_internet: "Phone, internet and TV", insurance: "Insurance",
  groceries: "Groceries", dining: "Eating out", transport: "Transport and fuel", health: "Health",
  childcare: "Childcare and school", shopping: "Shopping", gifts: "Gifts and donations", travel: "Travel", other: "Other",
};
const BILL_TO_BUDGET = {
  housing: "housing", electricity: "utilities", gas: "utilities", water: "utilities", internet: "phone_internet", mobile: "phone_internet",
  tv: "phone_internet", home_insurance: "insurance", auto_insurance: "insurance", life_insurance: "insurance", other: "other",
};
export const budgetCat = (billCategory) => BILL_TO_BUDGET[billCategory] || "other";

/** Labels to find records at tax time. They sort receipts; they are not tax advice. */
export const TAX_TAGS = { "": "Not a tax record", medical: "Medical", donation: "Donation", childcare: "Childcare", home_office: "Home office", business: "Business", moving: "Moving", other: "Other tax record" };

export const monthOf = (day) => String(day || "").slice(0, 7);
export const thisMonth = (today = iso(new Date())) => today.slice(0, 7);
export const monthName = (ym, style = "long") => new Intl.DateTimeFormat("en-US", { month: style, year: style === "long" ? "numeric" : undefined, timeZone: "UTC" }).format(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1));
export const monthsOfYear = (year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);

/** A repeating item counts from its start month. Records made before start existed count from January. */
const running = (item, ym) => (item.start || "0000-00") <= ym;
const monthlyIncome = (i) => round2((Number(i.amount) || 0) * (CYCLES[i.cycle] ?? 1));

/** Spending and income for one month, by budget category. */
export function monthReport(state, ym) {
  const spent = Object.fromEntries(Object.keys(BUDGET_CATS).map((c) => [c, 0]));
  for (const b of state.bills || []) if (running(b, ym)) spent[budgetCat(b.category)] += monthly(b);
  for (const g of state.groceries || []) if (monthOf(g.date) === ym) spent.groceries += g.price * Math.max(1, Number(g.qty) || 1);
  for (const e of state.expenses || []) if (monthOf(e.date) === ym) spent[BUDGET_CATS[e.category] ? e.category : "other"] += Number(e.amount) || 0;
  const income = round2((state.income || []).filter((i) => running(i, ym)).reduce((s, i) => s + monthlyIncome(i), 0));
  const rows = Object.keys(BUDGET_CATS).map((c) => {
    const budget = Number(state.budgets?.[c]) || 0, used = round2(spent[c]);
    return { cat: c, name: BUDGET_CATS[c], spent: used, budget, left: round2(budget - used), over: budget > 0 && used > budget };
  });
  const total = round2(rows.reduce((s, r) => s + r.spent, 0));
  return { month: ym, income, spent: total, left: round2(income - total), savingsRate: income ? Math.round(((income - total) / income) * 100) : 0, rows, over: rows.filter((r) => r.over) };
}

/** The whole year, month by month: what a person hands over at tax time. */
export function yearReport(state, year, today = iso(new Date())) {
  const months = monthsOfYear(year).filter((m) => m <= thisMonth(today));
  const reports = months.map((m) => monthReport(state, m));
  const cats = Object.keys(BUDGET_CATS).filter((c) => reports.some((r) => r.rows.find((x) => x.cat === c).spent));
  const tax = (state.expenses || []).filter((e) => e.tax && e.date?.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date));
  const taxTotals = {};
  for (const e of tax) taxTotals[e.tax] = round2((taxTotals[e.tax] || 0) + Number(e.amount));
  return {
    year, months, cats,
    table: cats.map((c) => ({ cat: c, name: BUDGET_CATS[c], values: reports.map((r) => r.rows.find((x) => x.cat === c).spent), total: round2(reports.reduce((s, r) => s + r.rows.find((x) => x.cat === c).spent, 0)) })),
    income: reports.map((r) => r.income), spent: reports.map((r) => r.spent),
    totalIncome: round2(reports.reduce((s, r) => s + r.income, 0)), totalSpent: round2(reports.reduce((s, r) => s + r.spent, 0)),
    tax, taxTotals,
  };
}

const csvCell = (v) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@\t]/.test(s) ? `"${(/^[=+\-@\t]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** Two CSV files: the month-by-month summary and every tax record with its receipt names. */
export function yearCsv(report) {
  const head = ["Category", ...report.months.map((m) => monthName(m, "short")), "Total"];
  const summary = [head, ...report.table.map((r) => [r.name, ...r.values.map((v) => v.toFixed(2)), r.total.toFixed(2)]),
    ["Total spent", ...report.spent.map((v) => v.toFixed(2)), report.totalSpent.toFixed(2)], ["Income", ...report.income.map((v) => v.toFixed(2)), report.totalIncome.toFixed(2)]];
  const records = [["Date", "Payee", "Category", "Tax label", "Amount", "Note", "Receipts"],
    ...report.tax.map((e) => [e.date, e.payee, BUDGET_CATS[e.category] || "Other", TAX_TAGS[e.tax] || e.tax, Number(e.amount).toFixed(2), e.note, (e.files || []).map((f) => f.name).join("; ")])];
  return { summary: toCsv(summary), records: toCsv(records) };
}

/** When a bill is due this month and whether it is paid. */
export function billDue(bill, today = iso(new Date())) {
  const ym = thisMonth(today), paid = (bill.paid || []).includes(ym);
  if (!bill.dueDay) return { ym, paid, state: paid ? "paid" : "none", days: null };
  const [y, m] = ym.split("-").map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const due = `${ym}-${String(Math.min(Number(bill.dueDay), last)).padStart(2, "0")}`;
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
  return { ym, paid, due, days, state: paid ? "paid" : bill.autopay ? "auto" : days < 0 ? "late" : days <= 7 ? "soon" : "later" };
}
