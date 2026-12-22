import { test } from "node:test";
import assert from "node:assert/strict";
import { billDue, monthReport, toCsv, yearCsv, yearReport } from "../site/js/budget.js";
import { demoFamily, protectedValues } from "../site/js/demo.js";

const state = {
  bills: [{ id: "bill_1", category: "electricity", amount: 100, cycle: "monthly", dueDay: 20 }, { id: "bill_2", category: "water", amount: 60, cycle: "bi-monthly", start: "2026-06" }],
  groceries: [{ item: "butter_454g", price: 6.99, qty: 2, date: "2026-12-03", store: "A" }],
  expenses: [{ id: "exp_1", payee: "Dentist", amount: 300, date: "2026-12-05", category: "health", tax: "medical", files: [{ name: "r.pdf" }] }, { id: "exp_2", payee: "Fuel", amount: 50, date: "2026-11-05", category: "transport", tax: "" }],
  income: [{ id: "inc_1", amount: 2000, cycle: "monthly" }],
  budgets: { health: 200, utilities: 200 },
};

test("a month adds bills, groceries and expenses, and flags categories over budget", () => {
  const r = monthReport(state, "2026-12");
  assert.equal(r.income, 2000);
  assert.equal(r.spent, round(100 + 30 + 13.98 + 300));
  assert.deepEqual(r.over.map((x) => x.cat), ["health"]);
  assert.equal(monthReport(state, "2026-05").rows.find((x) => x.cat === "utilities").spent, 100); // water starts in June
});

test("the year report runs month by month and keeps tax records with their receipts", () => {
  const y = yearReport(state, 2026, "2026-12-17");
  assert.equal(y.months.length, 12);
  assert.equal(y.table.find((r) => r.cat === "transport").total, 50);
  assert.deepEqual(y.taxTotals, { medical: 300 });
  const csv = yearCsv(y);
  assert.match(csv.records, /2026-12-05,Dentist,Health,Medical,300\.00,,r\.pdf/);
  assert.match(csv.summary, /^Category,Jan,Feb/);
});

test("CSV cells cannot start a spreadsheet formula", () => {
  assert.equal(toCsv([["=HYPERLINK(1)", "a,b"]]), `"'=HYPERLINK(1)","a,b"\r\n`);
});

test("bill status: due soon, late, paid and autopay", () => {
  const b = { dueDay: 20 };
  assert.equal(billDue(b, "2026-12-17").state, "soon");
  assert.equal(billDue(b, "2026-12-22").state, "late");
  assert.equal(billDue({ ...b, paid: ["2026-12"] }, "2026-12-22").state, "paid");
  assert.equal(billDue({ ...b, autopay: true }, "2026-12-22").state, "auto");
  assert.equal(billDue({ dueDay: 31 }, "2026-02-10").due, "2026-02-28");
});

test("logins, payees and income sources are protected from leaving", () => {
  const values = protectedValues(demoFamily("2026-12-17")).map((v) => v.value);
  for (const v of ["Tidepool-Lantern-55", "amara.okafor.ascu", "Little Acorn Daycare", "Salary, Amara"]) assert.ok(values.includes(v), v);
});

function round(n) { return Math.round(n * 100) / 100; }

test("everyday words from the app's own lists are never treated as secrets", () => {
  const state = { ...demoFamily("2026-12-17"), library: { folders: [{ name: "Documents" }, { name: "Amara scans" }], files: [] } };
  const values = protectedValues(state).map((v) => v.value);
  for (const v of ["Documents", "Fuel", "Eating out", "School supplies"]) assert.ok(!values.includes(v), v);
  assert.ok(values.includes("Amara scans"));
  assert.equal(values.length, new Set(values).size);
});
