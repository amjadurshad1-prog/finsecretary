// node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { deriveKey, seal, unseal } from "../site/js/vault.js";
import { CATEGORIES, SHOPPABLE, band, daysUntil, firstYearSaving, kpis, monthly, parseDay, renewals } from "../site/js/calc.js";
import { LeakBlocked, OutboundGuard, buildPayload, checkPayload, findLeaks, inspectJson, maskText, roundTo5 } from "../site/js/firewall.js";
import { demoFamily, protectedValues } from "../site/js/demo.js";
import { makeIcs } from "../site/js/ics.js";
import { parseCsv, parseName, parseText, readAmount, readDate } from "../site/js/importer.js";
import { binderFile, binderModel } from "../site/js/binder.js";
import { PARTNERS } from "../partners/partners.mjs";
import { partnerFiles } from "../partners/template.mjs";

const TODAY = "2026-12-16", family = demoFamily(TODAY), secrets = protectedValues(family);

test("vault: round trip, wrong password, and one changed byte", async () => {
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey("correct horse battery", salt);
  const a = await seal(family, key, salt), b = await seal(family, key, salt);
  assert.notEqual(a, b, "a fresh IV each time");
  assert.deepEqual((await unseal(a, "correct horse battery")).data, family);
  await assert.rejects(unseal(a, "correct horse batterz"));
  const bytes = Buffer.from(a, "base64"); bytes[60] ^= 1;
  await assert.rejects(unseal(bytes.toString("base64"), "correct horse battery"));
  assert.ok(!Buffer.from(a, "base64").toString("latin1").includes("Juniper"));
  await assert.rejects(crypto.subtle.exportKey("raw", key), "the key cannot be exported");
});

test("dates and money", () => {
  assert.equal(parseDay("2026-02-30"), null);
  assert.deepEqual([-1, 0, 30, 31, 60, 61, 90, 91].map(band), ["overdue", "30", "30", "60", "60", "90", "90", "later"]);
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
  assert.equal(monthly({ amount: 58.4, cycle: "bi-monthly" }), 29.2);
  assert.equal(firstYearSaving({ amount: 100, cycle: "monthly" }, { monthly: 80, setup_fee: 25 }), 215);
  const k = kpis(family, TODAY);
  assert.equal(k.total, Math.round(family.bills.reduce((s, b) => s + monthly(b), 0) * 100) / 100);
  assert.equal(Math.round((k.auto + k.manual) * 100), Math.round(k.total * 100));
  const r = renewals(family, TODAY);
  assert.deepEqual(k.renewals, { overdue: r.filter((x) => x.days < 0).length, 30: r.filter((x) => x.days >= 0 && x.days <= 30).length, 60: r.filter((x) => x.days > 30 && x.days <= 60).length, 90: r.filter((x) => x.days > 60 && x.days <= 90).length });
});

test("firewall: the allowlist", () => {
  assert.deepEqual(buildPayload("internet", 94.99), { category: "internet", monthly_amount: 95 });
  assert.equal(roundTo5(1), 5);
  assert.deepEqual(checkPayload({ category: "internet", monthly_amount: 95 }, SHOPPABLE), []);
  for (const bad of [{ category: "internet", monthly_amount: 94.99 }, { category: "internet", monthly_amount: 94 }, { category: "Larkspur Fibre", monthly_amount: 95 }, { category: "internet", monthly_amount: 95, account: "x" }, { category: "internet" }, null, []]) assert.ok(checkPayload(bad, SHOPPABLE).length, JSON.stringify(bad));
});

test("firewall: every demo bill's real payload is clean, every secret is caught", () => {
  for (const b of family.bills.filter((x) => SHOPPABLE.includes(x.category))) assert.deepEqual(findLeaks(JSON.stringify(buildPayload(b.category, monthly(b))), secrets), []);
  const ref = family.bills[1].accountRef;
  for (const text of [ref, ref.toLowerCase(), ref.split("").join(" "), ref.replace(/-/g, "."), btoa(`ref ${ref}`), encodeURIComponent(`x ${ref}`), '{"a":"\\u004cF-77120934"}']) assert.ok(findLeaks(text, secrets).length, text);
  for (const s of secrets) assert.ok(findLeaks(`{"x":"${s.value}"}`, secrets).length, s.label);
});

test("firewall: ordinary words are not treated as secrets", () => {
  const state = { household: "Our household", bills: [{ id: "bill_1", category: "water", provider: "Water", location: "Desk" }], documents: [{ holder: "Bill Young" }], contacts: [{ name: "Will Page", role: "Doctor", phone: "555-0199" }] };
  const s = protectedValues(state);
  assert.deepEqual(findLeaks("Will my water bill go up? Ask the doctor about the page.", s), []);
  assert.ok(findLeaks("Ask Will Page", s).length);
  assert.ok(findLeaks("call 555 0199", s).length);
});

test("firewall: the guard stops a request before the network", async () => {
  const sent = [];
  const target = { location: { origin: "https://app.test", href: "https://app.test/" }, fetch: async (url, init) => { sent.push([String(url), init?.body]); return new Response("{}"); } };
  const guard = new OutboundGuard(() => secrets);
  guard.install(target, { transform: (u, t) => maskText(t, secrets) });
  await target.fetch("https://ai.test/v1", { method: "POST", body: "My provider is Larkspur Fibre" });
  assert.match(sent[0][1], /\[internet provider, bill_2\]/);
  const plain = new OutboundGuard(() => secrets), t2 = { ...target, fetch: target.fetch };
  t2.fetch = async (...a) => { sent.push(a); return new Response("{}"); };
  plain.install(t2);
  await assert.rejects(t2.fetch("https://evil.test/", { method: "POST", body: "LF-77120934" }), LeakBlocked);
  await assert.rejects(t2.fetch("https://evil.test/?q=Larkspur%20Fibre"), LeakBlocked);
  await assert.rejects(t2.fetch(new Request("https://evil.test/", { method: "POST", body: "LF-77120934" })), LeakBlocked);
  await assert.rejects(t2.fetch("https://evil.test/", { method: "POST", headers: { "x-note": "LF-77120934" }, body: "hi" }), LeakBlocked);
  assert.equal(sent.length, 1); assert.equal(plain.blocked, 4); assert.equal(plain.leakedBytes, 0);
});

test("firewall: the leak counter is a measurement, not a constant", () => {
  const g = new OutboundGuard(() => [{ label: "x", value: "ab" + "cdefgh" }]);
  g.inspect("t", "https://a.test/", "xabcdefghx"); // inside a longer word: the scanner lets it by
  assert.equal(g.leakedBytes, 8);
});

test("firewall: the shared inspector", () => {
  assert.deepEqual(inspectJson({ category: "internet", monthly_amount: 95 }), []);
  const found = inspectJson({ name: "A", email: "a@b.co", phone: "416-555-0142", policy: "CM-AUTO-3390217", amount: 94.99, password: "x" });
  for (const want of ["email address", "phone number", "policy or document reference", "password-like field", "name or address field", "exact amount (round it first)"]) assert.ok(found.includes(want), want);
});

test("calendar: valid lines, only future alarms, no personal data", () => {
  const all = renewals(family, TODAY), ahead = all.filter((r) => r.days >= 0), text = makeIcs(all);
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, ahead.length);
  assert.equal((text.match(/TRIGGER:-P\d+D/g) || []).length, ahead.flatMap((r) => [90, 60, 30, 7].filter((n) => n <= r.days)).length);
  for (const l of text.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75);
  assert.deepEqual(findLeaks(text, secrets), []);
});

test("import: dates, amounts, CSV, text and file names", () => {
  assert.equal(readDate("2027-02-01"), "2027-02-01"); assert.equal(readDate("March 4, 2027"), "2027-03-04");
  assert.equal(readDate("03/04/2027"), "", "could be March or April"); assert.equal(readDate("25/12/2026"), "2026-12-25");
  assert.equal(readAmount("$1,284.50"), 1284.5);
  const [a, b] = parseCsv('Payee,Category,Amount,Due date,Account,Autopay\n"Smith, Jones & Co",internet,84.50,2027-02-01,A-1234,yes\nLife Co,life insurance,41,2027-02-11,,no\n', "x.csv");
  assert.equal(a.provider, "Smith, Jones & Co"); assert.equal(a.amount, 84.5); assert.equal(a.autopay, true); assert.equal(b.category, "life_insurance");
  assert.throws(() => parseCsv("a,b\n1,2", "x.csv"));
  const t = parseText("Brightwater Broadband\nInvoice\nAccount number: BW-99120\nAmount due: $84.50\nDue date: February 1, 2027\n", "b.pdf");
  assert.deepEqual([t.provider, t.category, t.amount, t.due, t.accountRef], ["Brightwater Broadband", "internet", 84.5, "2027-02-01", "BW-99120"]);
  const n = parseName("Brightwater-internet-84.50-2027-02-01.jpg");
  assert.equal(n.amount, 84.5); assert.equal(n.due, "2027-02-01"); assert.equal(n.category, "internet");
});

test("binder: no passwords, masked references, escaped text", () => {
  const state = structuredClone(family); state.bills[0].provider = "<img src=x onerror=alert(1)>";
  for (const fullRefs of [false, true]) {
    const html = binderFile(binderModel(state, { fullRefs }));
    for (const b of family.bills) if (b.portalPassword) assert.ok(!html.includes(b.portalPassword) && !html.includes(b.portalUser));
    assert.equal(html.includes("LF-77120934"), fullRefs);
    assert.ok(!html.includes("<img"));
  }
});

test("partners: prices follow their rules and never go below the floor", async () => {
  for (const p of PARTNERS) {
    const { quote } = await import(`data:text/javascript,${encodeURIComponent(partnerFiles(p)["quotes.js"])}`);
    for (const category of Object.keys(CATEGORIES)) {
      const q = quote({ category, monthly_amount: 100 });
      if (!p.rates[category]) { assert.equal(q.ok, false); continue; }
      const [open, floor] = p.rates[category];
      assert.equal(q.monthly, Math.round(open * 10000) / 100);
      const low = quote({ category, monthly_amount: 100, competing_monthly: 5 });
      assert.equal(low.monthly, Math.round(floor * 10000) / 100);
      assert.ok(quote({ category, monthly_amount: 100, competing_monthly: 200 }).monthly <= q.monthly);
      assert.ok(q.offer_id.length <= 40 && low.offer_id.length <= 40);
    }
    assert.equal(quote({ category: "internet", monthly_amount: 94 }).ok, false);
    assert.equal(quote({ category: "constructor", monthly_amount: 95 }).ok, false);
  }
});

test("no outside script, style, font or image in the app", () => {
  const walk = (d) => readdirSync(d).flatMap((n) => { const f = `${d}/${n}`; return statSync(f).isDirectory() ? (n === "runtime" || n === "vendor" ? [] : walk(f)) : [f]; });
  for (const f of walk("site").filter((x) => /\.(html|js|css)$/.test(x))) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /(?:src|href)=["']https?:|url\(["']?https?:|from ["']https?:|import\(["']https?:/, f);
  }
});

test("groceries: the butter case, windows, quantities and the shared list", async () => {
  const { grocerySummary, matchItem, missedOn, knownPrices, checkItemsPayload, ITEM_IDS } = await import("../site/js/grocery.js");
  const day = (n) => new Date(Date.UTC(2026, 11, 16 + n)).toISOString().slice(0, 10);
  const state = { groceries: [
    { id: "b1", item: "butter_454g", store: "Store A", price: 6.99, qty: 1, date: day(0), seen: { store: "Store B", price: 4.99, date: day(0) } },
    { id: "b2", item: "eggs_12", store: "Store B", price: 3.99, qty: 1, date: day(-20) },
    { id: "b3", item: "eggs_12", store: "Store A", price: 5.29, qty: 2, date: day(0) },
    { id: "b4", item: "milk_4l", store: "store a", price: 6.49, qty: 1, date: day(0) },
    { id: "b5", item: "milk_4l", store: "Store A", price: 5.99, qty: 1, date: day(-1) },
  ], groceryQuotes: [{ store: "Store C", item: "eggs_12", price: 4.29, on: day(3) }] };
  const prices = knownPrices(state);
  assert.equal(missedOn(state.groceries[0], prices).extra, 2, "the butter case: $6.99 against $4.99");
  assert.equal(missedOn(state.groceries[2], prices).extra, 2, "eggs: 2 × (5.29 − 4.29); the $3.99 was 20 days earlier");
  assert.equal(missedOn(state.groceries[3], prices).extra, 0, "the same store in other letters is not another store");
  const s = grocerySummary(state, day(0));
  assert.equal(s.missedMonth, 4); assert.equal(s.misses[0].extra, 2);
  assert.equal(matchItem("peanut butter"), "peanut_butter_1kg"); assert.equal(matchItem("Butter"), "butter_454g"); assert.equal(matchItem("Dragon fruit"), "");
  assert.deepEqual(checkItemsPayload({ items: ["butter_454g"] }), []);
  for (const bad of [{ items: [] }, { items: ["Amara's butter"] }, { items: ["butter_454g", "butter_454g"] }, { items: ["milk_4l"], store: "A" }, { items: ITEM_IDS.concat("x").slice(0, 31) }]) assert.ok(checkItemsPayload(bad).length, JSON.stringify(bad));
  const fam = demoFamily(TODAY), g = grocerySummary(fam, TODAY);
  assert.ok(g.misses.some((m) => m.name.startsWith("Butter") && m.extra === 2));
});

test("grocers: prices follow their list and refuse anything else", async () => {
  const { GROCERS } = await import("../partners/partners.mjs");
  const { grocerFiles } = await import("../partners/grocer-template.mjs");
  for (const g of GROCERS) {
    const { itemPrices } = await import(`data:text/javascript,${encodeURIComponent(grocerFiles(g)["prices.js"])}`);
    const r = itemPrices({ items: Object.keys(g.deals) });
    assert.ok(r.ok && r.prices.every((p) => p.price === g.deals[p.item] && p.deal));
    assert.equal(itemPrices({ items: ["butter_454g", "Amara"] }).ok, false);
    assert.equal(itemPrices({ items: [] }).ok, false);
  }
});
