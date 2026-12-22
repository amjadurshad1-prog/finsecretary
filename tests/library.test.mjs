import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, fileHay, locationMap, taxFiles } from "../site/js/library.js";

const people = [{ name: "Amara Okafor", first: "Amara" }, { name: "Nils Lindqvist", first: "Nils" }];

test("file names sort into the right kind, person and year", () => {
  assert.deepEqual(classify("Passport scan - Amara.pdf", "", people), { type: "passport", cat: "id", year: null, person: "Amara Okafor" });
  assert.equal(classify("nils_payslip_2026-11.pdf", "", people).type, "pay_stub");
  assert.equal(classify("salary slip Oct 2026.pdf").type, "pay_stub");
  assert.equal(classify("T4 2025 Nils.pdf", "", people).cat, "income");
  assert.equal(classify("NOA_2025.pdf").type, "assessment");
  assert.equal(classify("scan0042.pdf", "Canada Revenue Agency Notice of Assessment 2025").type, "assessment");
  assert.equal(classify("IMG_2231.jpg").cat, "other");
  assert.equal(classify("Lease agreement 2024.pdf").year, 2024);
});

test("the name wins over text inside", () => {
  assert.equal(classify("passport.pdf", "this mentions insurance policy").type, "passport");
});

test("a search for salary slip finds a file named payslip", () => {
  const f = { name: "nils_payslip_2026-11.pdf", path: "Work", ...classify("nils_payslip_2026-11.pdf", "", people) };
  assert.match(fileHay(f).toLowerCase(), /salary slip/);
});

test("the location map flags what is missing", () => {
  const state = {
    documents: [{ type: "passport", holder: "Amara Okafor", location: "Fire safe" }, { type: "passport", holder: "Tove Okafor-Lindqvist", location: "Passport office" }],
    income: [{ owner: "Nils Lindqvist" }], bills: [],
    library: { files: [{ name: "Passport Amara.pdf", type: "passport", cat: "id", person: "Amara Okafor" }, { name: "payslip Nils Nov.pdf", type: "pay_stub", cat: "income", year: 2026, person: "Nils Lindqvist" }] },
  };
  const rows = locationMap(state, new Date("2026-12-17"));
  assert.equal(rows.find((r) => r.label === "Passport, Amara Okafor").missing, false);
  assert.equal(rows.find((r) => r.label === "Passport, Tove Okafor-Lindqvist").missing, true);
  assert.equal(rows.find((r) => r.label === "Pay stubs 2026, Nils Lindqvist").missing, false);
  assert.equal(rows.find((r) => r.label === "Tax return 2025").missing, true);
  assert.equal(taxFiles(state, 2026).length, 1);
});

test("a name on its own line inside a PDF still finds the person", () => {
  assert.equal(classify("scan0042.pdf", "Notice of Assessment 2025\nNils Lindqvist\n", people).person, "Nils Lindqvist");
});
