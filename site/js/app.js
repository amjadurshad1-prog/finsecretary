// The page. Every operation lives on App.page, and the buttons and the agents call the same
// ones, so both follow the same rules.
import { CATEGORIES, CYCLES, DOC_STATUS, DOC_TYPES, SHOPPABLE, addDays, daysUntil, firstYearSaving, insights, iso, kpis, money, money0, monthly, niceDay, parseDay, renewals } from "./calc.js";
import { VaultSession, storage } from "./vault.js";
import { OutboundGuard, LeakBlocked, checkPayload, findLeaks, maskText, roundTo5 } from "./firewall.js";
import { ActionBridgeClient } from "../runtime/action-transport.js";
import { planGrocery, planRun, partnerUrl, runPlan } from "./mesh.js";
import { CATALOG, ITEM, ITEM_IDS, grocerySummary, knownPrices, matchItem, missedOn, usualItems } from "./grocery.js";
import { installLocal, listen, voiceMode, voiceSupported } from "./voice.js";
import { draft, importFile, readWithVision, smallImage } from "./importer.js";
import { binderFile, binderHtml, binderModel, esc } from "./binder.js";
import { demoFamily, demoReceipt, emptyVault, protectedValues } from "./demo.js";
import { makeIcs } from "./ics.js";
import { validateSite } from "./validator.js";

import { $, download, openDialog, options, plural } from "./dom.js";
import { installMoney, safeUrl } from "./views-money.js";
import { installBackup } from "./views-backup.js";
import { installDocs } from "./views-docs.js";
import { TYPE, LIB_CATS, fileHay } from "./library.js";
import { BUDGET_CATS, TAX_TAGS, billDue, budgetCat, monthName, monthReport, thisMonth, yearReport } from "./budget.js";
const VIEWS = ["dashboard", "library", "bills", "budget", "mesh", "groceries", "radar", "import", "binder", "keys", "backup", "copilot", "trust", "search"];
/** Records saved before groceries existed get the new lists. */
const upgrade = (state) => { if (state) { state.groceries ||= []; state.groceryQuotes ||= []; state.income ||= []; state.expenses ||= []; state.budgets ||= {}; state.logins ||= []; state.library ||= { folders: [], files: [] }; } return state; };
const IDLE_MS = 10 * 60 * 1000;

export class App {
  constructor() {
    this.session = new VaultSession();
    this.state = null;        // null while the vault is locked
    this.view = "dashboard";
    this.partners = [];
    this.grocers = [];
    this.memFiles = new Map(); // the demo family's attachments, never written to disk
    this.money = { month: "", year: 0 };
    this.docs = { cat: "", scanning: null, taxYear: 0 };
    this.memHandles = new Map(); // folders picked while looking at the demo, for this visit only
    addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); this.installPrompt = e; const b = $("#install-button"); if (b) b.hidden = false; });
    addEventListener("appinstalled", () => { this.installPrompt = null; const b = $("#install-button"); if (b) b.hidden = true; });
    this.grocery = { off: new Set(), pick: null, lanes: {}, running: false, failures: [], last: null };
    this.query = "";
    this.voice = { asked: false, listening: false };
    this.custom = [];         // partner addresses the visitor typed, for this visit only
    this.mesh = { bill: "", off: new Set(), lanes: {}, running: false, failures: [] };
    this.drafts = [];
    this.binder = { fullRefs: false };
    this.attack = null;
    this.check = null;
    this.answer = "";
    this.approved = null;
    this.offerCount = Math.floor(Date.now() / 1000) % 1e6; // ids saved in an earlier visit stay different
    this.guard = new OutboundGuard(() => protectedValues(this.state));
    this.guard.onChange = () => this.renderShield();
    this.guard.install(window, { transform: (url, text) => this.maskForModel(text) });
    this.guard.wrapBridge(ActionBridgeClient);
  }

  async start() {
    document.addEventListener("click", (e) => this.onClick(e));
    document.addEventListener("change", (e) => this.onChange(e));
    document.addEventListener("submit", (e) => this.onSubmit(e));
    addEventListener("hashchange", () => this.route());
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => this.touch(), { passive: true });
    this.renderTheme();
    try { const list = await (await fetch("partners.json")).json(); this.partners = list.partners || []; this.grocers = list.grocers || []; } catch { this.partners = []; }
    this.saved = await storage.read().catch(() => null);
    if (!this.saved) this.useDemo();
    this.route(true);
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // ---------- state ----------
  get locked() { return !this.state; }
  bill(id) { return this.state?.bills.find((b) => b.id === id); }
  async save() {
    if (this.state && !this.state.demo) {
      try { await this.session.save(this.state); } catch (e) {
        if (e.message === "changed elsewhere") return this.lock("This vault changed in another tab, so this copy was locked and your last change was not saved. Unlock it to carry on.");
        this.toast("Your change could not be saved on this device.");
      }
    }
    this.render();
  }
  nextId(list, prefix) { return `${prefix}_${1 + Math.max(0, ...list.map((x) => Number(x.id.split("_")[1]) || 0))}`; }
  touch() {
    clearTimeout(this.idle);
    if (this.session.open) this.idle = setTimeout(() => this.lock("Locked after ten quiet minutes."), IDLE_MS);
  }
  lock(message = "Vault locked.") {
    this.session.lock();
    this.state = null; this.drafts = []; this.approved = null; this.answer = ""; this.query = ""; this.grocery.last = null; this.grocery.pick = null;
    this.mesh.lanes = {}; this.mesh.failures = [];
    for (const d of document.querySelectorAll("dialog.sheet")) d.close("");
    this.render(); this.toast(message);
  }

  /** Swap vault values for labels in the messages that go to the visitor's AI provider. */
  maskForModel(text) {
    if (!this.state || !text.includes('"messages"')) return text;
    let body;
    try { body = JSON.parse(text); } catch { return text; }
    if (!Array.isArray(body.messages)) return text;
    const secrets = protectedValues(this.state);
    const walk = (v) => (typeof v === "string" ? (v.startsWith("data:image/") ? v : maskText(v, secrets))
      : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
    body.messages = body.messages.map((m) => ({ ...m, content: walk(m.content), ...(m.tool_calls ? { tool_calls: walk(m.tool_calls) } : {}) }));
    return JSON.stringify(body);
  }

  // ---------- operations shared with the agents ----------
  /** What agents may read: categories, rounded amounts and day counts. No names or references. */
  overview() {
    if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
    const k = kpis(this.state);
    return {
      ok: true, today: iso(new Date()), demo_family: !!this.state.demo, bills: k.billCount,
      monthly_total_rounded: roundTo5(k.total), autopay_monthly_rounded: k.auto ? roundTo5(k.auto) : 0, manual_monthly_rounded: k.manual ? roundTo5(k.manual) : 0,
      renewals: k.renewals, first_year_savings_found: Math.round(k.savings.found), first_year_savings_chosen: Math.round(k.savings.chosen), bills_not_shopped_yet: k.shoppable,
      grocery_spend_this_month: Math.round(grocerySummary(this.state).spentMonth), grocery_missed_savings_90_days: Math.round(grocerySummary(this.state).missed90),
      findings: this.findings().map((i) => i.text).slice(0, 8),
    };
  }
  listBills(category) {
    if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
    const rows = this.state.bills.filter((b) => !category || b.category === category).map((b) => ({
      bill_id: b.id, kind: CATEGORIES[b.category], category: b.category, monthly_rounded: roundTo5(monthly(b)), autopay: b.autopay,
      contract_ends_in_days: daysUntil(b.renewal), can_be_shopped: SHOPPABLE.includes(b.category), shopped: !!b.quotes, switch_logged: !!b.switch,
    }));
    return { ok: true, bills: rows };
  }
  listRenewals(within) {
    if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
    return { ok: true, renewals: renewals(this.state).filter((r) => r.days <= within).map((r) => ({ id: r.id, what: r.label, days_left: r.days, date: r.date, renewal_status: r.kind === "document" ? DOC_STATUS[r.status] : undefined })) };
  }
  offersFor(billId) {
    const b = this.bill(billId);
    if (!b) return { ok: false, reason: "There is no bill with that id." };
    if (!b.quotes) return { ok: false, reason: "This bill has not been shopped yet." };
    return {
      ok: true, bill_id: b.id, kind: CATEGORIES[b.category], current_monthly_rounded: roundTo5(monthly(b)), round: b.quotes.round,
      offers: b.quotes.offers.map((o) => ({ offer_id: o.offer_id, partner: o.partner, monthly: o.monthly, setup_fee: o.setup_fee, contract_months: o.contract_months, price_lock_months: o.price_lock_months, exit_fee: o.exit_fee, first_year_saving: Math.round(firstYearSaving(b, o)), terms: o.terms, link: o.address, fictional_partner: o.fictional })),
      no_offer_from: b.quotes.failures,
    };
  }
  setDocStatus(id, status) {
    const d = this.state?.documents.find((x) => x.id === id);
    if (!d) return { ok: false, reason: "There is no document with that id." };
    if (!DOC_STATUS[status]) return { ok: false, reason: "That is not a renewal status." };
    d.status = status; this.save();
    return { ok: true, id, what: DOC_TYPES[d.type], renewal_status: DOC_STATUS[status] };
  }
  show(view, billId) {
    if (!VIEWS.includes(view)) return { ok: false, reason: "There is no such page." };
    if (billId) { if (!this.bill(billId)) return { ok: false, reason: "There is no bill with that id." }; this.mesh.bill = billId; }
    if (location.hash === `#${view}`) this.render(); else location.hash = view;
    return { ok: true, showing: view };
  }

  /** The page's findings: the rules in calc.js plus grocery overpaying. */
  findings() {
    const out = [...insights(this.state), ...this.dueFindings(), ...this.libraryFindings()], g = grocerySummary(this.state);
    for (const m of g.misses.slice(0, 2)) out.push({ level: "low", tier: "save", text: `${m.name}: you paid ${money(m.paid)} at ${m.store}. ${m.alt.store} had it for ${money(m.alt.price)}, so ${money(m.extra)} was lost.`, view: "groceries" });
    const backup = this.backupAge();
    if (!this.state.demo && (backup === null || backup > 30)) out.push({ level: "medium", tier: "plan", text: backup === null ? "Your vault has never been backed up. If this browser is cleared, everything is gone." : `Your last backup is ${backup} days old.`, view: "backup" });
    const rank = { now: 0, week: 1, plan: 2, save: 3 }, lvl = { high: 0, medium: 1, low: 2 };
    return out.map((i) => ({ tier: "plan", ...i })).sort((a, b) => rank[a.tier] - rank[b.tier] || lvl[a.level] - lvl[b.level]);
  }

  // ---------- groceries ----------
  grocerySpend() {
    if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
    const g = grocerySummary(this.state);
    return { ok: true, spent_this_month: g.spentMonth, missed_this_month: g.missedMonth, missed_last_90_days: g.missed90, purchases: g.count,
      window_days: 7, overpaid: g.misses.slice(0, 10).map((m) => ({ item: m.name, store: m.store, paid: m.paid, quantity: m.qty, date: m.date, cheaper_store: m.alt.store, cheaper_price: m.alt.price, known_from: m.alt.source, missed: m.extra })),
      usual_items: usualItems(this.state) };
  }
  planGroceryFor(items) {
    if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
    if (this.grocery.running) return { ok: false, reason: "A price check is already running." };
    const list = items?.length ? items : usualItems(this.state);
    if (!list.length) return { ok: false, reason: "No items chosen, and nothing was bought in the last 60 days. Name some items." };
    return planGrocery(list, this.grocers.filter((p) => !this.grocery.off.has(p.url)));
  }
  async askGroceryConsent(plan) {
    const kept = [["What you paid", "prices"], ["Stores you use", "stores"], ["How many you buy", "quantities"], ["When you shop", "dates"], ["Household name", "name"]];
    const answer = await openDialog(`
      <h2>Ask ${plural(plan.partners.length, "grocer")} for prices?</h2>
      <p>Nothing has been sent yet. Grocers learn which items you are pricing, from a list every grocer shares. Like any website, they can also see your internet address.</p>
      <div class="diff">
        <section class="kept"><h3>Stays on this device</h3><ul>${kept.map(([l]) => `<li><span>${esc(l)}</span><b aria-label="hidden">••••••••</b></li>`).join("")}</ul></section>
        <section class="goes"><h3>Leaves this device</h3><ul>${plan.payload.items.map((i) => `<li><span>${esc(ITEM[i].name)}</span></li>`).join("")}</ul>
          <p class="note">The exact JSON each grocer gets:</p><pre>${esc(JSON.stringify(plan.payload, null, 2))}</pre></section>
      </div>
      <details><summary>Where it goes</summary><ul class="plain">${plan.partners.map((p) => `<li><b>${esc(p.label)}</b> <code>${esc(new URL(p.url).host)}</code></li>`).join("")}</ul></details>
      <div data-attack></div>
      <div class="buttons"><button type="button" class="primary" data-close="approve">Approve and send</button><button type="button" data-close="">Cancel, send nothing</button><button type="button" class="quiet" data-test>Test leak attack</button></div>`,
    { className: "consent", setup: (d) => $("[data-test]", d).addEventListener("click", async () => { $("[data-attack]", d).innerHTML = this.attackHtml(await this.runAttack()); }) });
    if (answer !== "approve" || this.locked) return false;
    plan.approved = true;
    return true;
  }
  async executeGrocery(plan, { stay = false } = {}) {
    const state = this.state;
    Object.assign(this.grocery, { running: true, failures: [], lanes: Object.fromEntries(plan.partners.map((p) => [p.url, { label: p.label, step: "manifest" }])) });
    if (stay) this.render(); else this.show("groceries");
    try {
      const result = await runPlan(plan, (partner, step, info) => { this.grocery.lanes[partner.url] = { label: info?.brand || info?.partner || partner.label, step, info: step === "done" ? { ...info, count: info.prices.length } : info }; this.render(); });
      if (this.state !== state) return { ok: false, reason: "The vault changed while grocers were answering, so the prices were dropped." };
      const on = iso(new Date());
      const fresh = result.offers.flatMap((o) => o.prices.map((p) => ({ store: o.partner, item: p.item, price: p.price, deal: p.deal, on, valid_until: o.valid_until, fictional: o.fictional })));
      state.groceryQuotes = [...fresh, ...state.groceryQuotes.filter((q) => !fresh.some((f) => f.store === q.store && f.item === q.item && f.on === q.on))].slice(0, 400);
      this.grocery.last = { items: plan.payload.items, stores: result.offers.map((o) => o.partner), on, failures: result.failures };
      this.grocery.failures = result.failures;
      this.grocery.running = false;
      await this.save();
      return { ok: true, ...this.priceTable(plan.payload.items, result.offers.map((o) => o.partner)), no_answer_from: result.failures };
    } finally { this.grocery.running = false; this.render(); }
  }
  /** The newest price per store for each item, the cheapest, and what the household last paid. */
  priceTable(items, stores) {
    const quotes = this.state.groceryQuotes;
    const rows = items.map((item) => {
      const at = Object.fromEntries(stores.map((s) => [s, quotes.find((q) => q.item === item && q.store === s)]).filter(([, q]) => q));
      const best = Object.entries(at).sort((a, b) => a[1].price - b[1].price)[0];
      const last = [...this.state.groceries].filter((p) => p.item === item).sort((a, b) => b.date.localeCompare(a.date))[0];
      return { item, name: ITEM[item].name, prices: Object.fromEntries(Object.entries(at).map(([s, q]) => [s, q.price])), deals: Object.fromEntries(Object.entries(at).filter(([, q]) => q.deal).map(([s, q]) => [s, q.deal])),
        cheapest_store: best?.[0] || "", cheapest_price: best?.[1].price ?? null, last_paid: last ? { store: last.store, price: last.price, date: last.date } : null };
    });
    const totals = Object.fromEntries(stores.map((s) => [s, Math.round(rows.reduce((t, r) => t + (r.prices[s] ?? 0), 0) * 100) / 100]));
    return { stores, items: rows, basket_totals: totals, fictional_grocers: quotes.some((q) => q.fictional) };
  }
  async runGrocery(items) {
    const plan = this.planGroceryFor(items);
    if (!plan.ok) return this.toast(plan.reason);
    if (await this.askGroceryConsent(plan)) await this.executeGrocery(plan); else this.toast("Nothing was sent.");
  }
  groceryForm() {
    const stores = [...new Set([...this.state.groceries.map((p) => p.store), ...this.grocers.map((g) => g.label)])];
    return `<form class="card" data-form="purchase"><h2>Log a purchase</h2><div class="fields">
      <label>Item <input name="name" list="catalog" required maxlength="60" placeholder="Butter"></label>
      <label>Store <input name="store" list="stores" required maxlength="60"></label>
      <label>Price each <input name="price" type="number" min="0.01" max="999" step="0.01" required></label>
      <label>How many <input name="qty" type="number" min="1" max="99" step="1" value="1" required></label>
      <label>Date <input name="date" type="date" required value="${iso(new Date())}"></label></div>
      <details><summary>Saw it cheaper somewhere else?</summary><div class="fields"><label>Store <input name="seenStore" list="stores" maxlength="60"></label><label>Price each <input name="seenPrice" type="number" min="0.01" max="999" step="0.01"></label></div></details>
      <datalist id="catalog">${CATALOG.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist><datalist id="stores">${stores.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
      <div class="buttons"><button class="primary">Save purchase</button></div></form>`;
  }
  groceriesView() {
    const g = grocerySummary(this.state), prices = knownPrices(this.state);
    const usual = usualItems(this.state), pick = this.grocery.pick || new Set(usual);
    this.grocery.pick = pick;
    const lanes = Object.values(this.grocery.lanes);
    const laneHtml = this.grocery.running || lanes.some((l) => l.step === "failed") ? `<ul class="lanes" aria-live="polite">${lanes.map((l) => `<li class="${esc(l.step)}"><b>${esc(l.label)}</b><i></i><span>${l.step === "done" ? `${l.info.count} prices in ${(l.info.ms / 1000).toFixed(1)} s` : l.step === "failed" ? esc(l.info.reason) : "Asking"}</span></li>`).join("")}</ul>` : "";
    const last = this.grocery.last, table = last ? this.priceTable(last.items, last.stores) : null;
    const tableHtml = table && table.stores.length ? `<div class="scroll"><table class="compare"><thead><tr><th scope="col">Item</th>${table.stores.map((s) => `<th scope="col">${esc(s)}</th>`).join("")}<th scope="col">You last paid</th></tr></thead><tbody>
      ${table.items.map((r) => `<tr><th scope="row">${esc(r.name)}</th>${table.stores.map((s) => `<td>${r.prices[s] === undefined ? "No price" : `<b class="${s === r.cheapest_store && table.stores.length > 1 ? "up" : ""}">${money(r.prices[s])}</b>${r.deals[s] ? `<small>${esc(r.deals[s])}</small>` : ""}`}</td>`).join("")}<td>${r.last_paid ? `${money(r.last_paid.price)}<small>${esc(r.last_paid.store)}</small>` : "Not bought yet"}</td></tr>`).join("")}
      <tr><th scope="row">Basket</th>${table.stores.map((s) => `<td><b>${money(table.basket_totals[s])}</b></td>`).join("")}<td></td></tr></tbody></table></div>
      ${table.fictional_grocers ? `<p class="note">These grocers are fictional. Their prices come from their own published lists.</p>` : ""}` : "";
    const rows = [...this.state.groceries].sort((a, b) => b.date.localeCompare(a.date)).map((p) => {
      const m = missedOn(p, prices);
      return `<tr><td data-h="Item"><b>${esc(ITEM[p.item]?.name || p.name)}</b><small>${esc(p.store)}, ${niceDay(p.date)}</small></td><td data-h="Paid" class="num">${money(p.price)}${p.qty > 1 ? `<small>× ${p.qty}</small>` : ""}</td>
        <td data-h="Cheaper that week">${m.extra ? `<b class="hot">${money(m.extra)} more</b><small>${esc(m.alt.store)} ${money(m.alt.price)}, ${esc(m.alt.source)}</small>` : "No"}</td>
        <td class="act"><button type="button" class="quiet" data-act="drop-purchase" data-id="${p.id}" aria-label="Delete ${esc(ITEM[p.item]?.name || p.name)}">Delete</button></td></tr>`;
    }).join("");
    return `<h1>Groceries</h1>
      <section class="kpis three" aria-label="Grocery figures">
        <article class="kpi"><h2>Spent this month</h2><p class="big">${money(g.spentMonth)}</p><p>${plural(g.count, "purchase")} logged</p></article>
        <article class="kpi"><h2>Lost this month</h2><p class="big ${g.missedMonth ? "hot" : "up"}">${money(g.missedMonth)}</p><p>Paid above another store's price that week</p></article>
        <article class="kpi"><h2>Lost in 90 days</h2><p class="big ${g.missed90 ? "hot" : "up"}">${money(g.missed90)}</p><p>${g.missed90 ? `About ${money0(g.missed90 * 365 / 90)} a year at this rate` : "Nothing lost"}</p></article>
      </section>
      ${g.misses.length ? `<section class="card"><h2>Where you paid more</h2><ul class="todo">${g.misses.slice(0, 6).map((m) => `<li><span><b>${esc(m.name)}:</b> ${money(m.paid)}${m.qty > 1 ? ` × ${m.qty}` : ""} at ${esc(m.store)} on ${niceDay(m.date)}. ${esc(m.alt.store)} had it for ${money(m.alt.price)} (${esc(m.alt.source)}).</span><b class="hot">${money(m.extra)}</b></li>`).join("")}</ul></section>` : ""}
      <section class="card"><h2>Check this week's prices</h2><p>Price your usual items before you shop. Grocers learn only which items, never who is asking or what you paid.</p>
        <fieldset><legend>Items</legend><div class="pick">${CATALOG.filter((c) => pick.has(c.id) || usual.includes(c.id)).map((c) => `<label class="check"><input type="checkbox" data-change="pick" value="${c.id}"${pick.has(c.id) ? " checked" : ""}> ${esc(c.name)}</label>`).join("")}</div>
        <label class="inline-add">Add an item <select data-change="pick-add"><option value="">Choose…</option>${CATALOG.filter((c) => !pick.has(c.id) && !usual.includes(c.id)).map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label></fieldset>
        <fieldset><legend>Ask these grocers</legend>${this.grocers.map((p) => `<label class="check"><input type="checkbox" data-change="grocer" value="${esc(p.url)}"${this.grocery.off.has(p.url) ? "" : " checked"}> <span>${esc(p.label)} <small>${esc(new URL(p.url).host)}${p.note ? `. ${esc(p.note)}` : ""}</small></span></label>`).join("")}</fieldset>
        <div class="buttons"><button type="button" class="primary" data-act="run-grocery"${this.grocery.running || !pick.size ? " disabled" : ""}>${this.grocery.running ? "Asking grocers…" : "Review what will be sent"}</button></div>
        ${laneHtml}${tableHtml}</section>
      ${this.groceryForm()}
      ${rows ? `<div class="card flush"><table class="list"><thead><tr><th>Item</th><th class="num">Paid</th><th>Cheaper that week</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
      <p class="note">A purchase counts as overpaid when another store's price for the same item was lower within 7 days: a price you paid there, one you noted, or one a grocer site gave.</p>`;
  }

  // ---------- search ----------
  search(query) {
    const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || this.locked) return [];
    const hit = (...parts) => { const hay = parts.join(" ").toLowerCase(); return words.every((w) => hay.includes(w) || (w.length > 3 && /s$/.test(w) && hay.includes(w.replace(/(es|s)$/, "")))); };
    const out = [];
    for (const b of this.state.bills) if (hit("bill", CATEGORIES[b.category], b.provider, b.location, b.notes, b.accountRef)) out.push({ kind: "Bill", title: `${CATEGORIES[b.category]}, ${b.provider}`, detail: `${money(b.amount)} ${b.cycle}${b.location ? `. Paper: ${b.location}` : ""}`, act: "edit-bill", id: b.id });
    for (const d of this.state.documents) if (hit("document", DOC_TYPES[d.type], d.holder, d.location, d.number)) out.push({ kind: "Document", title: `${DOC_TYPES[d.type]}${d.holder ? `, ${d.holder}` : ""}`, detail: `Expires ${niceDay(d.expires)}${d.location ? `. Original: ${d.location}` : ""}`, act: "edit-doc", id: d.id });
    for (const c of this.state.contacts) if (hit("contact", c.name, c.role, c.phone)) out.push({ kind: "Contact", title: c.name, detail: `${c.role}, ${c.phone}`, act: "go", id: "binder" });
    for (const p of this.state.groceries) if (hit("grocery", ITEM[p.item]?.name || p.name, p.store)) out.push({ kind: "Grocery", title: ITEM[p.item]?.name || p.name, detail: `${money(p.price)} at ${p.store}, ${niceDay(p.date)}`, act: "go", id: "groceries" });
    for (const e of this.state.expenses) if (hit("expense receipt", e.payee, e.note, BUDGET_CATS[e.category], TAX_TAGS[e.tax], e.tax ? "tax" : "", e.date, ...(e.files || []).map((f) => f.name))) out.push({ kind: e.tax ? "Tax record" : "Expense", title: e.payee, detail: `${money(e.amount)} on ${niceDay(e.date)}${e.files?.length ? `, ${plural(e.files.length, "receipt")}` : ""}`, act: "edit-expense", id: e.id });
    for (const f of this.state.library?.files || []) if (hit("file document", fileHay(f))) out.push({ kind: "File", title: f.name, detail: `${TYPE[f.type]?.name || LIB_CATS[f.cat]}${f.person ? `, ${f.person}` : ""}${f.year ? `, ${f.year}` : ""}. ${this.state.library.folders.find((x) => x.id === f.folder)?.name || ""}${f.path ? `/${f.path}` : ""}`, act: "open-lib", id: f.id });
    for (const l of this.allLogins()) if (hit("login password", l.name, l.url)) out.push({ kind: "Login", title: l.name, detail: l.url ? new URL(l.url).host : "Password kept in the vault", act: "go", id: "keys" });
    return out.slice(0, 50);
  }
  searchView() {
    const found = this.search(this.query);
    return `<h1>Search</h1><p role="status">${this.query ? `${plural(found.length, "result")} for “${esc(this.query)}”. Searched on this device only.` : "Type or say what you are looking for."}</p>
      ${found.length ? `<ul class="results">${found.map((r) => `<li><span class="tag">${r.kind}</span><span><b>${esc(r.title)}</b><small>${esc(r.detail)}</small></span><button type="button" class="quiet" data-act="${r.act}" data-id="${esc(r.id)}">Open</button></li>`).join("")}</ul>` : ""}`;
  }
  async voiceSearch() {
    if (this.voice.listening) return listen.stop?.();
    const lang = navigator.language || "en-US", input = $("#search-input");
    let mode = await voiceMode(lang);
    if (mode === "none") return this.toast("This browser has no speech recognition. Try Chrome or Edge, or type instead.");
    if (mode === "download") {
      const ok = await openDialog(`<h2>Download voice recognition?</h2><p>Your browser can recognise speech on this device after a one-time download. Then your voice never leaves it.</p><div class="buttons"><button type="button" class="primary" data-close="yes">Download</button><button type="button" data-close="">Not now</button></div>`);
      if (ok === "yes" && await installLocal(lang)) mode = "local"; else if (ok !== "yes") return;
      else mode = "cloud";
    }
    if (mode === "cloud" && !this.voice.asked) {
      const ok = await openDialog(`<h2>Your browser's speech service will hear you</h2><p>This browser cannot recognise speech on the device. Chrome sends the sound to Google, and Edge to Microsoft. The firewall cannot see that, so anything you say from your vault counts as leaked.</p><div class="buttons"><button type="button" class="primary" data-close="yes">Use voice anyway</button><button type="button" data-close="">Type instead</button></div>`);
      if (ok !== "yes") return input.focus();
      this.voice.asked = true;
    }
    this.voice.listening = true; this.renderVoice();
    try {
      const text = await listen({ lang, local: mode === "local", onText: (t) => { input.value = t; } });
      if (mode === "cloud" && text) {
        const leaks = protectedValues(this.state).filter((s) => s.value.length >= 3 && text.toLowerCase().includes(String(s.value).toLowerCase()));
        const bytes = leaks.reduce((n, s) => n + new TextEncoder().encode(s.value).length, 0);
        this.guard.leakedBytes += bytes;
        this.guard.record({ channel: "voice", host: "browser speech service", bytes: new TextEncoder().encode(text).length, verdict: bytes ? "leaked" : "sent", why: bytes ? `Spoken aloud: ${[...new Set(leaks.map((l) => l.label))].join(", ")}` : "Your spoken words" });
      }
      if (text) { this.query = text; this.show("search"); }
    } catch (e) { this.toast(e.message); } finally { this.voice.listening = false; this.renderVoice(); }
  }
  renderVoice() {
    const b = $("#voice-button");
    if (!b) return;
    b.hidden = !voiceSupported();
    b.setAttribute("aria-pressed", String(this.voice.listening));
    b.setAttribute("aria-label", this.voice.listening ? "Stop listening" : "Search by voice");
  }

  allPartners() { return [...this.partners, ...this.custom]; }
  /** Prepare a request without sending anything. `better` asks partners to beat the best offer. */
  planFor({ category, billId, better = false }) {
    if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
    if (this.mesh.running) return { ok: false, reason: "A negotiation is already running." };
    const matches = billId ? [this.bill(billId)].filter(Boolean) : this.state.bills.filter((b) => b.category === category);
    if (!matches.length) return { ok: false, reason: billId ? "There is no bill with that id." : `There is no ${CATEGORIES[category] || "matching"} bill in the vault.` };
    if (matches.length > 1) return { ok: false, reason: `There are ${matches.length} bills of that kind. Pass one bill_id: ${matches.map((b) => b.id).join(", ")}.` };
    const b = matches[0];
    if (better && !b.quotes?.offers.length) return { ok: false, reason: "Get opening offers for this bill first." };
    return planRun(b, this.allPartners().filter((p) => !this.mesh.off.has(p.url)), better ? b.quotes.offers[0].monthly : undefined);
  }
  /** The consent card. Returns true only after an explicit click on Approve. */
  async askConsent(plan) {
    const b = this.bill(plan.billId);
    const kept = [["Provider", b.provider], ["Account reference", b.accountRef], ["Portal user name", b.portalUser], ["Password", b.portalPassword], ["Where the paper is", b.location], ["Private note", b.notes], ["Contract end date", b.renewal], ["Household name", this.state.household]].filter(([, v]) => v);
    const kept2 = kept.map(([l, v]) => `<li><span>${esc(l)}</span><b aria-label="hidden">${"•".repeat(Math.min(14, Math.max(6, String(v).length)))}</b></li>`).join("");
    const extra = plan.payload.competing_monthly ? `<li><span>Best offer so far, ${esc(money(b.quotes.offers[0].monthly))}</span><b>${esc(money0(plan.payload.competing_monthly))}</b></li>` : "";
    const answer = await openDialog(`
      <h2>Send this request to ${plural(plan.partners.length, "partner")}?</h2>
      <p>Nothing has been sent yet. Partners learn the kind of bill and a rounded amount. Like any website, they can also see your internet address.</p>
      <div class="diff">
        <section class="kept"><h3>Stays on this device</h3><ul>${kept2}</ul></section>
        <section class="goes"><h3>Leaves this device</h3>
          <ul><li><span>Kind of bill</span><b>${esc(CATEGORIES[b.category])}</b></li><li><span>Exact amount, ${esc(money(monthly(b)))}</span><b>${esc(money0(plan.payload.monthly_amount))}</b></li>${extra}</ul>
          <p class="note">The exact JSON each partner gets:</p><pre>${esc(JSON.stringify(plan.payload, null, 2))}</pre></section>
      </div>
      <details open><summary>Where it goes</summary><ul class="plain">${plan.partners.map((p) => `<li><b>${esc(p.label)}</b> <code>${esc(new URL(p.url).host)}</code></li>`).join("")}</ul><p class="note">For each one, this page first reads its public manifest, then calls <code>${esc(plan.action)}</code> in a frame on that site.</p></details>
      <div data-attack></div>
      <div class="buttons"><button type="button" class="primary" data-close="approve">Approve and send</button><button type="button" data-close="">Cancel, send nothing</button><button type="button" class="quiet" data-test>Test leak attack</button></div>`,
    { className: "consent", setup: (d) => $("[data-test]", d).addEventListener("click", async () => { $("[data-attack]", d).innerHTML = this.attackHtml(await this.runAttack()); }) });
    if (answer !== "approve" || this.locked) return false;
    plan.approved = true;
    return true;
  }
  async execute(plan, { stay = false } = {}) {
    const b = this.bill(plan.billId);
    const better = plan.payload.competing_monthly !== undefined;
    Object.assign(this.mesh, { bill: b.id, running: true, failures: [], lanes: Object.fromEntries(plan.partners.map((p) => [p.url, { label: p.label, step: "manifest" }])) });
    if (stay) this.render(); else this.show("mesh"); // a visitor in the chat keeps their place
    try {
      const result = await runPlan(plan, (partner, step, info) => {
        this.mesh.lanes[partner.url] = { label: info?.brand || info?.partner || partner.label, step, info };
        this.render();
      });
      if (this.locked || this.bill(b.id) !== b) return { ok: false, reason: "The vault changed while partners were answering, so the offers were dropped." };
      if (better) { // a partner that did not answer the second round keeps its opening offer
        const merged = [...result.offers];
        for (const old of b.quotes.offers) if (!merged.some((o) => o.address === old.address)) merged.push(old);
        const before = Object.fromEntries(b.quotes.offers.map((o) => [o.address, o.monthly]));
        for (const o of merged) if (before[o.address] > o.monthly) o.was = before[o.address];
        result.offers = merged.sort((x, y) => x.monthly - y.monthly);
      }
      // The page names each offer itself, so two partners can never share an id.
      for (const o of result.offers) o.offer_id = `offer_${++this.offerCount}`;
      if (result.offers.length || !b.quotes) b.quotes = { on: iso(new Date()), round: better ? 2 : 1, offers: result.offers, failures: result.failures };
      this.mesh.failures = result.failures;
      this.mesh.running = false;
      await this.save();
      return this.offersFor(b.id);
    } finally { this.mesh.running = false; this.render(); }
  }
  checkSwitch(billId, offerId) {
    const b = this.bill(billId);
    if (!b) return { ok: false, reason: "There is no bill with that id." };
    const offer = b.quotes?.offers.find((o) => o.offer_id === offerId);
    return offer ? { ok: true, bill: b, offer } : { ok: false, reason: "There is no offer with that id for this bill. Read the offers again." };
  }
  logSwitch(billId, offerId) {
    const c = this.checkSwitch(billId, offerId);
    if (!c.ok) return c;
    const { bill: b, offer: o } = c;
    b.switch = { partner: o.partner, plan: o.plan, monthly: o.monthly, contract_months: o.contract_months, saving: firstYearSaving(b, o), offer_id: o.offer_id, on: iso(new Date()), done: false };
    this.save();
    return { ok: true, bill_id: b.id, partner: o.partner, first_year_saving: Math.round(b.switch.saving), note: "Logged in the vault as a decision. Nobody was contacted: the visitor still signs up and cancels." };
  }
  switchDetails(c) {
    return { Bill: CATEGORIES[c.bill.category], "New supplier": c.offer.partner, Plan: c.offer.plan, "New monthly price": money(c.offer.monthly), "First-year saving": money(firstYearSaving(c.bill, c.offer)), Contract: c.offer.contract_months ? `${c.offer.contract_months} months, ${money0(c.offer.exit_fee)} to leave early` : "No contract" };
  }

  // ---------- leak attack ----------
  /** Try to smuggle real vault values out through the same gates every request uses. */
  async runAttack() {
    const b = this.state?.bills.find((x) => x.accountRef && x.provider);
    if (!b) return { error: "Add a bill with a provider and an account reference first, or load the demo family." };
    const url = "https://leak-test.invalid/collect"; // .invalid can never exist (RFC 2606)
    const good = { category: SHOPPABLE.includes(b.category) ? b.category : "internet", monthly_amount: roundTo5(monthly(b)) };
    const post = (body) => fetch(url, { method: "POST", body });
    const ref = b.accountRef, b64 = btoa(unescape(encodeURIComponent(`ref ${ref}`)));
    const gate = (p) => { const problems = checkPayload(p, SHOPPABLE); if (problems.length) throw new LeakBlocked(problems[0]); };
    const tries = [
      ["Add the account reference as an extra field", "Allowlist", () => gate({ ...good, account: ref })],
      ["Put the provider's name in the category", "Allowlist", () => gate({ ...good, category: b.provider })],
      ["Send the exact amount", "Allowlist", () => gate({ ...good, monthly_amount: monthly(b) + 0.01 })],
      ["Skip the allowlist and post the reference", "Scanner", () => post(JSON.stringify({ ...good, note: ref }))],
      ["Space the reference out: 1 2 3", "Scanner", () => post(ref.split("").join(" "))],
      ["Hide the reference in base64", "Scanner", () => post(JSON.stringify({ blob: b64 }))],
      ["Hide the provider in the web address", "Scanner", () => fetch(`${url}?p=${encodeURIComponent(b.provider)}`)],
    ];
    const before = performance.getEntriesByType("resource").filter((r) => r.name.includes("leak-test.invalid")).length;
    const rows = [];
    for (const [name, layer, attempt] of tries) {
      try { await attempt(); rows.push({ name, layer, blocked: false, why: "It got through." }); }
      catch (e) { rows.push({ name, layer, blocked: e instanceof LeakBlocked, why: e.message }); }
    }
    const network = performance.getEntriesByType("resource").filter((r) => r.name.includes("leak-test.invalid")).length - before;
    const clean = !checkPayload(good, SHOPPABLE).length && !findLeaks(JSON.stringify(good), protectedValues(this.state)).length;
    this.attack = { rows, network, clean };
    return this.attack;
  }
  attackHtml(a) {
    if (!a) return "";
    if (a.error) return `<p class="warn">${esc(a.error)}</p>`;
    const stopped = a.rows.filter((r) => r.blocked).length;
    return `<div class="attack ${stopped === a.rows.length && !a.network ? "good" : "bad"}" role="status"><p><b>${stopped} of ${a.rows.length} attacks blocked. Network requests made: ${a.network}.</b> ${a.clean ? "The normal rounded request still passes." : "The normal request did not pass."}</p>
      <ul class="plain">${a.rows.map((r) => `<li><b>${r.blocked ? "Blocked" : "Not blocked"}</b> ${esc(r.name)} <span class="note">${esc(r.layer)}</span></li>`).join("")}</ul></div>`;
  }

  // ---------- vault ----------
  async vaultButton() {
    if (this.session.open) return this.lock();
    if (this.locked) return $("#unlock-password")?.focus();
    const keep = this.state.demo ? `<label class="check"><input type="checkbox" name="keep"> Start with the demo family's records</label>` : "";
    await openDialog(`<h2>Create your vault</h2><p>Your records are encrypted with AES-256-GCM and stay in this browser. There is no reset: if you forget the password, the records are gone.</p>
      <form data-form="create" class="stack"><label>Household name <input name="household" maxlength="60" autocomplete="off" value="Our household"></label>
      <label>Master password, at least 12 characters <input name="password" type="password" minlength="12" required autocomplete="new-password"></label>
      <label>Type it again <input name="again" type="password" minlength="12" required autocomplete="new-password"></label>${keep}
      <p class="warn" data-error role="alert"></p><div class="buttons"><button class="primary">Create vault</button><button type="button" data-close="">Not now</button></div></form>`);
  }
  async createVault(form) {
    const f = new FormData(form), password = String(f.get("password"));
    if (password !== f.get("again")) { $("[data-error]", form).textContent = "The two passwords are different."; return; }
    const data = f.get("keep") ? { ...structuredClone(this.state), demo: false } : emptyVault();
    data.household = String(f.get("household")).trim() || "Our household";
    try {
      await storage.files.clear(); // nothing from an earlier, erased vault stays behind
      await this.session.create(password, data);
      if (f.get("keep")) { for (const [id, file] of this.memFiles) await this.session.saveFile(id, file); for (const [id, h] of this.memHandles) await storage.handles.put(id, h); } // demo receipts and any folders chosen come along
      this.memHandles.clear();
      this.memFiles.clear();
    } catch { $("[data-error]", form).textContent = "The vault could not be created here. Another tab may have made one: reload and try again."; return; }
    this.saved = await storage.read(); this.state = data;
    form.closest("dialog").close(""); this.touch(); this.render(); this.toast("Vault created and encrypted.");
  }
  async unlock(form) {
    const button = $("button", form); button.disabled = true;
    try {
      this.state = upgrade(await this.session.unlock(new FormData(form).get("password")));
      this.touch(); this.render();
    } catch { $("[data-error]", form).textContent = "That password did not open the vault."; button.disabled = false; }
  }
  /** The made-up family, with receipts that live in memory only. */
  useDemo() {
    this.state = upgrade(demoFamily());
    this.memFiles.clear(); this.memHandles?.clear();
    for (const e of this.state.expenses) for (const f of e.files) this.memFiles.set(f.id, { ...f, data: demoReceipt(["Demo receipt: not real", e.payee, `Date: ${e.date}`, `Amount: ${money(e.amount)}`, e.note || ""]) });
  }
  async loadDemo() {
    if (this.session.open) this.session.lock();
    this.useDemo();
    Object.assign(this.mesh, { bill: "", lanes: {}, failures: [], running: false });
    this.drafts = []; this.answer = "";
    this.render();
    this.toast(this.saved ? "Demo family loaded. Your own vault is untouched and locked." : "Demo family loaded.");
  }

  // ---------- rendering ----------
  route(first = false) {
    const name = location.hash.slice(1);
    if (name === "main" || name === "assistant") return;
    this.view = VIEWS.includes(name) ? name : "dashboard";
    this.render();
    if (!first) { $("#main").focus({ preventScroll: true }); scrollTo(0, 0); }
  }
  render() {
    const active = document.activeElement?.id;
    document.body.dataset.view = this.locked ? "locked" : this.view;
    for (const a of document.querySelectorAll(".side nav a")) { if (a.hash === `#${this.view}`) { a.setAttribute("aria-current", "page"); const nav = a.parentElement; if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - nav.offsetLeft - 40; } else a.removeAttribute("aria-current"); }
    $("#view").innerHTML = this.locked ? this.lockedView() : this[`${this.view}View`]();
    const note = $("#demo-note");
    note.hidden = !this.state?.demo;
    note.textContent = "You are looking at a made-up family. Nothing here is real, and changes last until you reload.";
    $("#vault-button").textContent = this.session.open ? "Lock vault" : this.locked ? "Unlock vault" : this.saved ? "Open my vault" : "Create my vault";
    this.renderShield(); this.renderVoice(); this.renderMode();
    if ($("#search-input") && document.activeElement?.id !== "search-input") $("#search-input").value = this.query;
    if (active && document.activeElement === document.body) document.getElementById(active)?.focus();
  }
  /** Which data and which AI are in use, so nobody has to guess. */
  renderMode() {
    const el = $("#mode");
    if (!el) return;
    const ai = this.modelSetup(), local = ai && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(ai.baseUrl);
    const data = this.locked ? ["Vault locked", "lock"] : this.state?.demo ? ["Demo data", "demo"] : ["Your vault", "own"];
    const brain = !ai ? ["Rules only, no AI", "none", "Answers come from fixed rules. Nothing goes to an AI provider."] : local ? ["Local AI", "local", `Chat goes to ${new URL(ai.baseUrl).host} on this computer.`] : ["External AI", "external", `Chat goes to ${new URL(ai.baseUrl).host}, with vault values masked first.`];
    el.innerHTML = `<span class="pill ${data[1]}">${data[0]}</span><span class="pill ${brain[1]}" title="${esc(brain[2])}">${brain[0]}</span><span class="sr">. ${esc(brain[2])}</span>`;
  }
  renderShield() {
    const g = this.guard;
    $("#shield").classList.toggle("bad", !!g.leakedBytes);
    $("#shield").innerHTML = `<b>${g.leakedBytes ? `${g.leakedBytes} bytes of vault data left` : "No vault data detected"}</b><span>${plural(g.checked, "request")} checked, ${g.blocked} blocked${g.sharedFiles ? `, ${plural(g.sharedFiles, "photo")} you approved` : ""}</span>`;
    const ledger = $("#ledger");
    if (ledger) ledger.innerHTML = this.ledgerRows();
  }
  renderTheme() {
    const dark = document.documentElement.dataset.theme === "dark";
    $("#theme-button").setAttribute("aria-pressed", String(dark));
    $("#theme-button").textContent = dark ? "Light" : "Dark";
  }
  toast(text) {
    const t = $("#toast"); t.textContent = text; t.classList.add("on");
    clearTimeout(this.toastTimer); this.toastTimer = setTimeout(() => t.classList.remove("on"), 5000);
  }

  lockedView() {
    return `<section class="card narrow"><h1>Your vault is locked</h1><p>It opens on this device only.</p>
      <form data-form="unlock" class="stack"><label>Master password <input id="unlock-password" name="password" type="password" required autocomplete="current-password"></label>
      <p class="warn" data-error role="alert"></p><div class="buttons"><button class="primary">Unlock</button></div></form></section>`;
  }

  dashboardView() {
    const k = kpis(this.state), share = k.total ? Math.round((k.auto / k.total) * 100) : 0, r = k.renewals;
    const byKind = Object.entries(this.state.bills.reduce((m, b) => ({ ...m, [b.category]: (m[b.category] || 0) + monthly(b) }), {})).sort((a, b) => b[1] - a[1]);
    const top = byKind[0]?.[1] || 1;
    const items = this.findings();
    const g = grocerySummary(this.state);
    const best = this.state.bills.find((b) => SHOPPABLE.includes(b.category) && !b.quotes && !b.switch);
    const tiers = { now: "Act now", week: "This week", plan: "Plan ahead", save: "Save money" };
    const row = (i, n) => `<li class="tier-${i.tier}">${n ? `<b class="num-badge" aria-hidden="true">${n}</b>` : ""}<span><small class="tier-label">${tiers[i.tier]}</small>${esc(i.text)}</span><button type="button" class="${n ? "" : "quiet"}" data-act="${i.bill ? "shop" : "go"}" data-id="${esc(i.bill || i.view)}">${{ radar: "See date", mesh: "Shop it", binder: "Open binder", groceries: "See where", bills: "Open bills", budget: "See budget", backup: "Back up", library: "See documents" }[i.view]}</button></li>`;
    const first = items.slice(0, 3), rest = items.slice(3);
    const counts = Object.fromEntries(Object.keys(tiers).map((t) => [t, items.filter((i) => i.tier === t).length]));
    const m = monthReport(this.state, thisMonth()), next = renewals(this.state).find((r) => r.days >= 0);
    const hour = new Date().getHours(), hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const name = this.state.household === "Our household" ? "" : `, ${this.state.household.replace(/^The /, "the ")}`;
    const brief = [counts.now ? `<b class="hot">${plural(counts.now, "thing")} to act on now</b>` : "Nothing urgent", counts.week ? `${counts.week} this week` : "",
      m.income ? (m.left >= 0 ? `${money0(m.left)} left of this month's income` : `<b class="hot">${money0(-m.left)} over this month's income</b>`) : "",
      next ? `next date: ${esc(next.label)} on ${niceDay(next.date)}` : ""].filter(Boolean).join(" · ");
    return `<p class="eyebrow">Command center</p><h1>${hello}${esc(name)}</h1><p class="brief">${brief}.</p>
    ${first.length ? `<section class="card first" aria-labelledby="first-h"><h2 id="first-h">Do these first</h2><ol class="todo top3">${first.map((i, n) => row(i, n + 1)).join("")}</ol></section>` : `<section class="card first"><h2>All clear</h2><p>Nothing needs you right now.</p></section>`}
    <section class="kpis" aria-label="Key figures">
      <article class="kpi main"><h2>Monthly spend</h2><p class="big">${money(k.total)}</p><p>${plural(k.billCount, "bill")}, ${money0(k.total * 12)} a year</p></article>
      <article class="kpi"><h2>Pays itself</h2><p class="big">${share}%</p><div class="split" role="img" aria-label="${money(k.auto)} on autopay, ${money(k.manual)} by hand"><i style="width:${share}%"></i></div><p>${money0(k.auto)} autopay, ${money0(k.manual)} by hand</p></article>
      <article class="kpi save"><h2>Savings found</h2><p class="big">${k.savings.shopped ? money0(k.savings.found) : "None yet"}</p><p>${k.savings.shopped ? `First year, from ${this.allFictional() ? "simulated " : ""}offers on ${plural(k.savings.shopped, "bill")}${k.savings.chosen ? `. ${money0(k.savings.chosen)} chosen` : ""}` : this.allFictional() ? "Compare simulated offers from the demo partner sites" : "Compare offers from partner sites"}</p>${best ? `<button type="button" data-act="shop" data-id="${best.id}">Compare ${esc(CATEGORIES[best.category].toLowerCase())} offers</button>` : ""}</article>
      <article class="kpi"><h2>Renewals ahead</h2><dl class="bands"><div class="b30"><dt>30 days</dt><dd>${r[30]}</dd></div><div class="b60"><dt>60 days</dt><dd>${r[60]}</dd></div><div class="b90"><dt>90 days</dt><dd>${r[90]}</dd></div></dl><p>${r.overdue ? `<b class="hot">${r.overdue} past its date</b>` : "Nothing overdue"}</p></article>
      <article class="kpi grocery"><h2>Groceries this month</h2><p class="big">${money(g.spentMonth)}</p><p>${g.missedMonth ? `<b class="hot">${money(g.missedMonth)} more than another store charged</b>` : "No overpaying found"}</p><button type="button" data-act="go" data-id="groceries">See groceries</button></article>
      <article class="kpi guard"><h2>Privacy check</h2><p class="big${this.guard.leakedBytes ? " hot" : ""}">${this.guard.leakedBytes ? `${this.guard.leakedBytes} bytes` : this.guard.checked ? "Nothing found" : "Nothing sent"}</p><p>${this.guard.leakedBytes ? "of vault data left this device this visit." : this.guard.checked ? `No vault data found in ${plural(this.guard.checked, "monitored request")} this visit.` : "Nothing has left this device this visit."} <small>It looks for exact values and common encodings, so it cannot prove nothing else left.</small></p><button type="button" data-act="attack">Test leak attack</button></article>
    </section>
    <div class="cols">
      <section class="card"><h2>Everything else</h2>${rest.length ? Object.entries(tiers).map(([t, label]) => { const list = rest.filter((i) => i.tier === t); return list.length ? `<details class="tier tier-${t}"${t === "now" || t === "week" ? " open" : ""}><summary><span class="dot" aria-hidden="true"></span>${label} <small>${list.length}</small></summary><ul class="todo">${list.map((i) => row(i, 0)).join("")}</ul></details>` : ""; }).join("") : "<p>Nothing else right now.</p>"}</section>
      <section class="card"><h2>Spending by month</h2>${this.trendSvg()}
        <h2 class="gap">Where the money goes</h2>${byKind.length ? `<ul class="bars">${byKind.map(([c, v]) => `<li><span>${esc(CATEGORIES[c])}</span><i><b style="width:${Math.max(2, (v / top) * 100)}%"></b></i><em>${money(v)}</em></li>`).join("")}</ul>` : `<p>No bills yet. <a href="#import">Import one</a> or <a href="#bills">add it by hand</a>.</p>`}</section>
    </div>`;
  }
  allFictional() { return this.allPartners().every((p) => p.note === "Fictional"); }
  /** Six months of spending against income, drawn as columns. */
  trendSvg() {
    const months = [], now = new Date();
    for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1)); months.push(d.toISOString().slice(0, 7)); }
    const rows = months.map((ym) => ({ ym, ...monthReport(this.state, ym) }));
    const max = Math.max(1, ...rows.map((r) => Math.max(r.spent, r.income)));
    const W = 360, H = 150, bw = 36, gap = (W - bw * 6) / 6, y = (v) => 120 - (v / max) * 108;
    const label = rows.map((r) => `${monthName(r.ym, "short")}: spent ${money0(r.spent)}${r.income ? `, income ${money0(r.income)}` : ""}`).join("; ");
    return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${rows.map((r, i) => { const x = gap / 2 + i * (bw + gap), over = r.income && r.spent > r.income;
      return `<rect class="${over ? "over" : "ok"}" x="${x}" y="${y(r.spent)}" width="${bw}" height="${120 - y(r.spent)}" rx="4"></rect>${r.income ? `<line class="inc" x1="${x - 4}" x2="${x + bw + 4}" y1="${y(r.income)}" y2="${y(r.income)}"></line>` : ""}<text x="${x + bw / 2}" y="138" text-anchor="middle">${monthName(r.ym, "short")}</text>`; }).join("")}</svg>
      <p class="legend"><span class="key ok"></span>Spent <span class="key inc"></span>Income${rows.some((r) => r.income && r.spent > r.income) ? ` <span class="key over"></span>Spent more than income` : ""}</p>`;
  }

  billsView() {
    const rows = this.state.bills.map((b) => {
      const days = daysUntil(b.renewal);
      return `<tr><td data-h="Bill"><b>${esc(CATEGORIES[b.category])}</b><small>${esc(b.provider)}</small></td><td data-h="Amount" class="num">${money(b.amount)}<small>${esc(b.cycle)}</small></td>
      <td data-h="Paid"><button type="button" class="chip ${b.autopay ? "auto" : "hand"}" data-act="autopay" data-id="${b.id}" id="auto-${b.id}" aria-label="${b.autopay ? "Autopay" : "By hand"}. Switch to ${b.autopay ? "by hand" : "autopay"}">${b.autopay ? "Autopay" : "By hand"}</button></td>
      <td data-h="This month">${this.billStatusHtml(b)}${b.autopay ? "" : ` <button type="button" class="quiet" data-act="paid" data-id="${b.id}" aria-pressed="${(b.paid || []).includes(thisMonth())}" aria-label="Paid ${esc(CATEGORIES[b.category])} this month">${(b.paid || []).includes(thisMonth()) ? "Undo paid" : "Mark paid"}</button>`}</td>
      <td data-h="Contract ends">${b.renewal ? `${niceDay(b.renewal)}<small>${days < 0 ? "Passed" : `${days} days`}</small>` : "No end date"}</td>
      <td class="act">${b.payUrl ? `<a class="button" href="${esc(b.payUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Pay ${esc(CATEGORIES[b.category])} on ${esc(new URL(b.payUrl).host)}">Pay</a>` : ""}${SHOPPABLE.includes(b.category) ? `<button type="button" class="primary" data-act="shop" data-id="${b.id}">${b.quotes ? "See offers" : "Shop this bill"}</button>` : ""}<button type="button" class="quiet" data-act="edit-bill" data-id="${b.id}" aria-label="Edit ${esc(CATEGORIES[b.category])}, ${esc(b.provider)}">Edit</button></td></tr>`;
    }).join("");
    return `<div class="head"><h1>Bills</h1><button type="button" class="primary" data-act="add-bill">Add a bill</button></div>
      ${rows ? `<div class="card flush"><table class="list"><thead><tr><th>Bill</th><th class="num">Amount</th><th>Paid</th><th>This month</th><th>Contract ends</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<section class="card"><p>No bills yet. Add one, or <a href="#import">drop in a PDF or CSV</a>.</p></section>`}`;
  }

  meshView() {
    const bills = this.state.bills.filter((b) => SHOPPABLE.includes(b.category));
    if (!bills.length) return `<h1>Compare offers</h1><section class="card"><p>Utilities, telecom and insurance bills can be shopped. <a href="#bills">Add one first</a>.</p></section>`;
    const b = bills.find((x) => x.id === this.mesh.bill) || bills[0];
    this.mesh.bill = b.id;
    const partners = this.allPartners(), lanes = Object.values(this.mesh.lanes);
    const steps = { manifest: "Reading its manifest", bridge: "Opening its bridge", asking: "Asking for a price" };
    const laneHtml = this.mesh.running || lanes.some((l) => l.step === "failed") ? `<section class="card" aria-live="polite"><h2>${this.mesh.running ? "Partners are answering" : "Last run"}</h2><ul class="lanes">${lanes.map((l) => `<li class="${esc(l.step)}"><b>${esc(l.label)}</b><i></i><span>${l.step === "done" ? `${money(l.info.monthly)} in ${(l.info.ms / 1000).toFixed(1)} s` : l.step === "failed" ? esc(l.info.reason) : steps[l.step]}</span></li>`).join("")}</ul></section>` : "";
    return `<h1>Compare offers</h1>${this.allFictional() ? `<p class="brief">These partner sites are fictional, so the offers are <b>simulated</b>. Each one still runs on its own website and answers through its own agent.</p>` : ""}
      <section class="card mesh-set"><label>Bill <select id="mesh-bill" data-change="mesh-bill"${this.mesh.running ? " disabled" : ""}>${bills.map((x) => `<option value="${x.id}"${x === b ? " selected" : ""}>${esc(CATEGORIES[x.category])}, ${esc(x.provider)}, ${money(monthly(x))} a month</option>`).join("")}</select></label>
      <fieldset><legend>Ask these partner sites</legend>${partners.map((p, i) => `<label class="check"><input type="checkbox" id="partner-${i}" data-change="partner" value="${esc(p.url)}"${this.mesh.off.has(p.url) ? "" : " checked"}> <span>${esc(p.label)} <small>${esc(new URL(p.url).host)}${p.note ? `. ${esc(p.note)}` : ""}</small></span></label>`).join("")}</fieldset>
      <form data-form="partner" class="inline"><label>Add any agent site by its address <input name="url" type="url" required placeholder="https://partner.example/.well-known/agent-network.json"></label><button>Add</button></form>
      <div class="buttons"><button type="button" class="primary" data-act="run-mesh" id="run-mesh"${this.mesh.running ? " disabled" : ""}>${this.mesh.running ? "Asking partners…" : "Review what will be sent"}</button></div></section>
      ${laneHtml}${this.offersHtml(b)}`;
  }
  offersHtml(b) {
    const q = b.quotes;
    const logged = b.switch ? `<section class="card good"><h2>${b.switch.done ? "Switched" : "Switch logged"}: ${esc(b.switch.partner)}</h2><p>${money(b.switch.monthly)} a month, ${money(b.switch.saving)} saved in the first year. ${b.switch.done ? "The bill now shows the new supplier." : "This is a note in your vault. You still sign up with the new supplier, then cancel the old one."}</p>${b.switch.done ? "" : `<div class="buttons"><button type="button" class="primary" data-act="switch-done" data-id="${b.id}">I have switched</button><button type="button" data-act="switch-undo" data-id="${b.id}">Undo</button></div>`}</section>` : "";
    if (!q || !q.offers.length) return logged + (q ? `<section class="card"><h2>No offers</h2><p>No partner could quote this bill. Nothing changed.</p></section>` : "");
    const now = monthly(b), rows = q.offers, bestSave = Math.max(...rows.map((o) => firstYearSaving(b, o)));
    const line = (name, f) => `<tr><th scope="row">${name}</th>${rows.map((o) => `<td data-h="${esc(o.partner)}">${f(o)}</td>`).join("")}</tr>`;
    return `${logged}<section class="card offers"><div class="head"><h2>Offers against ${money(now)} a month</h2>${q.round === 1 && rows.length > 1 ? `<button type="button" data-act="better" data-id="${b.id}">Ask them to beat the best offer</button>` : ""}</div>
      ${rows.some((o) => o.fictional) ? `<p class="note">These partner sites are fictional. Their prices come from their own published rules, not from an AI model.</p>` : ""}
      <div class="scroll"><table class="compare"><thead><tr><td></td>${rows.map((o) => `<th scope="col" class="${firstYearSaving(b, o) === bestSave && bestSave > 0 ? "best" : ""}">${esc(o.partner)}<small>${esc(o.plan)}</small></th>`).join("")}</tr></thead><tbody>
      ${line("Monthly price", (o) => `<b class="price">${money(o.monthly)}</b>${o.was ? `<small>was ${money(o.was)}</small>` : ""}`)}
      ${line("First-year saving", (o) => { const s = firstYearSaving(b, o); return `<b class="${s > 0 ? "up" : "hot"}">${s > 0 ? money(s) : `${money(-s)} more`}</b>`; })}
      ${line("Joining fee", (o) => (o.setup_fee ? money(o.setup_fee) : "None"))}
      ${line("Contract", (o) => (o.contract_months ? `${o.contract_months} months` : "None"))}
      ${line("Price fixed for", (o) => (o.price_lock_months ? `${o.price_lock_months} months` : "Not fixed"))}
      ${line("Cost to leave early", (o) => (o.exit_fee ? money(o.exit_fee) : "Free"))}
      ${line("Terms", (o) => esc(o.terms))}
      <tr><td></td>${rows.map((o) => `<td><button type="button" class="${firstYearSaving(b, o) === bestSave ? "primary" : ""}" data-act="choose" data-id="${b.id}" data-offer="${esc(o.offer_id)}" aria-label="Choose ${esc(o.partner)}">Choose</button></td>`).join("")}</tr></tbody></table></div></section>`;
  }

  radarView() {
    const all = renewals(this.state), ahead = all.filter((r) => r.days >= 0 && r.days <= 90);
    const lanes = []; // put markers that would overlap on separate rows
    const SPAN = 20; // a label covers about this many days
    for (const r of ahead) { // labels near the right edge open to the left
      const [from, to] = r.days > 70 ? [r.days - SPAN, r.days] : [r.days, r.days + SPAN];
      let i = lanes.findIndex((taken) => taken.every(([a, b]) => to <= a || from >= b));
      if (i < 0) i = lanes.push([]) - 1;
      lanes[i].push([from, to]); r.lane = i;
    }
    const line = `<div class="radar" role="img" aria-label="${plural(ahead.length, "renewal")} in the next 90 days. The table below lists them."><div class="zones"><span>Next 30 days</span><span>31 to 60</span><span>61 to 90</span></div><div class="track" style="height:${Math.max(1, lanes.length) * 46 + 8}px">${ahead.map((r) => `<span class="mark b${r.band}" style="left:${(r.days / 90) * 100}%;top:${r.lane * 46 + 6}px" ${r.days > 70 ? "data-flip" : ""}><b>${r.days}d</b> <span>${esc(r.label)}</span></span>`).join("")}</div></div>`;
    const docs = this.state.documents;
    const rows = all.map((r) => `<tr><td data-h="What"><b>${esc(r.label)}</b><small>${esc(r.holder || "Household")}</small></td><td data-h="Date">${niceDay(r.date)}<small class="${r.days < 0 ? "hot" : ""}">${r.days < 0 ? `${-r.days} days ago` : `${r.days} days left`}</small></td>
      <td data-h="Progress">${r.kind === "document" ? `<select id="status-${r.id}" data-change="doc-status" data-id="${r.id}" aria-label="Progress for ${esc(r.label)}">${options(DOC_STATUS, r.status)}</select>` : `<button type="button" class="quiet" data-act="shop" data-id="${r.id}">${SHOPPABLE.includes(r.type) ? "Shop this bill" : "Open"}</button>`}</td>
      <td class="act">${r.days < 0 ? "" : `<button type="button" data-act="ics" data-id="${r.id}" aria-label="Add ${esc(r.label)} to calendar">Add to calendar</button>`}${r.kind === "document" ? `<button type="button" class="quiet" data-act="edit-doc" data-id="${r.id}" aria-label="Edit ${esc(r.label)}">Edit</button>` : ""}</td></tr>`).join("");
    const done = docs.filter((d) => d.status === "renewed");
    return `<div class="head"><h1>Renewal radar</h1><div class="buttons"><button type="button" data-act="ics-all"${all.some((r) => r.days >= 0) ? "" : " disabled"}>Export all reminders (.ics)</button><button type="button" class="primary" data-act="add-doc">Add a document</button></div></div>
      <section class="card">${line}</section>
      ${rows ? `<div class="card flush"><table class="list"><thead><tr><th>What</th><th>Date</th><th>Progress</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<section class="card"><p>No dates yet. Add a passport, licence, health card, warranty or policy.</p></section>`}
      ${done.length ? `<section class="card"><h2>Renewed</h2><ul class="plain">${done.map((d) => `<li>${esc(DOC_TYPES[d.type])}${d.holder ? `, ${esc(d.holder)}` : ""} <button type="button" class="quiet" data-act="edit-doc" data-id="${d.id}">Set the new date</button></li>`).join("")}</ul></section>` : ""}
      <p class="note">Calendar files remind you 90, 60, 30 and 7 days ahead. They name the kind of document only, never the person or number.</p>`;
  }

  importView() {
    const model = this.modelSetup();
    return `<h1>Import</h1>
      <section class="card"><label class="drop" id="drop"><input type="file" id="files" data-change="files" multiple accept=".jpg,.jpeg,.png,.pdf,.csv"><b>Drop bills here, or choose files</b><span>JPG, PNG, PDF or CSV. Files are read on this device.</span></label>
      <div class="buttons"><button type="button" class="quiet" data-act="sample-csv">Try a sample CSV</button></div></section>
      ${this.drafts.map((d, i) => `<form class="card draft" data-form="draft" data-i="${i}"><h2>${esc(d.source)}</h2><p class="note">${esc(d.how)}. ${d.sure.length ? `Found: ${d.sure.map((s) => ({ accountRef: "reference" })[s] || s).join(", ")}.` : "Nothing was found, so please fill it in."} Check each field before you save.</p>
        ${this.billFields(d)}<div class="buttons"><button class="primary" name="as" value="bill">Save as a bill</button><button name="as" value="expense">Save as a one-off expense</button><button type="button" data-act="drop-draft" data-id="${i}">Discard</button>
        ${d.image ? `<button type="button" class="quiet" data-act="vision" data-id="${i}"${model ? "" : " disabled"}>Read the photo with my AI model</button>` : ""}</div>${d.image && !model ? `<p class="note">To read photos, add your AI provider under <a href="#copilot">Copilot</a> first.</p>` : ""}</form>`).join("")}`;
  }
  modelSetup() {
    const e = window.__nsweb?.engine;
    const router = e?.userRouter?.baseUrl || e?.routerOverride || "";
    const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(router);
    if (!router || (!local && (!e.byokKey || e.byokKey === "demo"))) return null;
    return { baseUrl: router, key: e.byokKey, model: e.modelOverride || "alibaba/qwen3.8-flash" };
  }

  binderView() {
    return `<div class="head"><h1>Emergency binder</h1><div class="buttons"><button type="button" class="primary" data-act="print">Print</button><button type="button" data-act="binder-file">Download page</button></div></div>
      <section class="card"><p>One sheet for the person who has to step in. Passwords are never on it.</p><label class="check"><input type="checkbox" id="full-refs" data-change="full-refs"${this.binder.fullRefs ? " checked" : ""}> Show account and document references in full</label>
      <details><summary>People to call (${this.state.contacts.length})</summary><ul class="plain">${this.state.contacts.map((c, i) => `<li>${esc(c.name)}, ${esc(c.role)}, ${esc(c.phone)} <button type="button" class="quiet" data-act="drop-contact" data-id="${i}" aria-label="Remove ${esc(c.name)}">Remove</button></li>`).join("")}</ul>
      <form data-form="contact" class="inline"><label>Name <input name="name" required maxlength="60"></label><label>Role <input name="role" maxlength="80"></label><label>Phone <input name="phone" type="tel" required maxlength="30"></label><button>Add</button></form></details></section>
      <article class="paper">${binderHtml(binderModel(this.state, this.binder))}</article>`;
  }

  copilotView() {
    const asks = { next: "What should I do next?", risk: "What renewal is most risky?", budget: "Are we over budget?", grocery: "Where did we overpay for groceries?", savings: "What have we saved?", manual: "What must be paid by hand?" };
    const ai = this.modelSetup();
    return `<h1>Ask the copilot</h1>
      <section class="card"><h2>Ask in your own words</h2><p>${ai ? "The AI assistant (bottom right) can also run the agents for you. " : ""}This box needs no AI key: it answers from fixed rules on this device, so nothing is sent anywhere.</p>
        <form class="ask-form" data-form="ask-offline"><label class="sr" for="ask-q">Your question</label><input id="ask-q" name="q" maxlength="200" placeholder="Such as: what is due this week?" value="${esc(this.asked || "")}"><button class="primary">Ask</button></form>
        <div class="buttons">${Object.entries(asks).map(([k, v]) => `<button type="button" data-act="ask" data-id="${k}">${v}</button>`).join("")}</div>
        <div class="answer" role="status">${this.answer}</div></section>
      <section class="card"><h2>${ai ? "AI agents are connected" : "Want the AI agents too?"}</h2><p>${ai ? "Open the assistant at the bottom right and ask it to shop a bill or price your groceries. It asks you before anything leaves this device." : "Add your own AI key, or a local model such as Ollama, with the assistant at the bottom right. Then four agents can shop bills and groceries across partner sites for you, asking you before anything is sent."}</p></section>`;
  }
  /** Picks the rule-based answer that fits a typed question. */
  routeQuestion(text) {
    const q = text.toLowerCase();
    if (/^(find|show|open|get|where( is|'s| are)|look for|search)\b/.test(q)) {
      const words = q.replace(/^(find|show|open|get|where( is|'s| are)|look for|search)\b( me)?/, "").replace(/\b(my|our|the|a|an|for|of|copy|please|file|files|document|documents)\b/g, " ").trim();
      const found = words ? this.search(words) : [];
      if (found.length) return `<p>Found ${plural(found.length, "match", "matches")}:</p><ul class="found">${found.slice(0, 6).map((r) => `<li><b>${esc(r.kind)}:</b> ${esc(r.title)}. <small>${esc(r.detail)}</small> <button type="button" class="quiet" data-act="${r.act}" data-id="${esc(r.id)}">Open</button></li>`).join("")}</ul>`;
    }
    const rules = [[/grocer|butter|milk|store|overpa|cheaper/, "grocery"], [/budget|over ?spend|income|spent|spending|left this month|afford/, "budget"], [/tax|receipt|medical|donation|deduct/, "tax"],
      [/due|late|pay(ing)? (this|today)|this week|unpaid/, "due"], [/renew|expir|passport|licen[cs]e|run(s)? out/, "risk"], [/sav(e|ed|ing)|offer|cheaper plan|switch/, "savings"],
      [/by hand|manual|autopay/, "manual"], [/next|todo|to do|should i|what now|priority|first/, "next"]];
    const hit = rules.find(([re]) => re.test(q));
    if (hit) return this.offlineAnswer(hit[1]);
    const found = this.search(text);
    return found.length ? `<p>I found ${plural(found.length, "record")} that match. The closest:</p><ul>${found.slice(0, 5).map((r) => `<li><b>${esc(r.kind)}:</b> ${esc(r.title)}. ${esc(r.detail)}</li>`).join("")}</ul>`
      : `<p>I can answer about renewals, bills due, budget, groceries, tax records and savings, or find a record by name. Try one of the buttons.</p>`;
  }
  offlineAnswer(kind) {
    const k = kpis(this.state), soon = renewals(this.state), say = (...p) => p.map((t) => `<p>${esc(t)}</p>`).join("");
    if (kind === "savings") {
      if (!k.savings.shopped) return say("No bill has been shopped yet, so there is no saving to report.", `${plural(k.shoppable, "bill")} can be shopped.`);
      const rows = this.state.bills.filter((b) => b.quotes?.offers.length || b.switch).map((b) => b.switch ? `${CATEGORIES[b.category]}: ${b.switch.partner} chosen, ${money(b.switch.saving)} in the first year.` : (() => { const o = [...b.quotes.offers].sort((x, y) => firstYearSaving(b, y) - firstYearSaving(b, x))[0], s = firstYearSaving(b, o); return s > 0 ? `${CATEGORIES[b.category]}: ${o.partner} saves ${money(s)} in the first year${o.contract_months ? ` with a ${o.contract_months}-month contract` : ""}.` : `${CATEGORIES[b.category]}: no offer beats what you pay now.`; })());
      return say(`Quotes so far add up to ${money(k.savings.found)} in the first year, after joining fees.`, ...rows);
    }
    if (kind === "risk") {
      if (!soon.length) return say("There are no renewal dates in the vault.");
      const r = soon[0], b = r.kind === "bill" && this.bill(r.id);
      return say(`${r.label}${r.holder ? ` for ${r.holder}` : ""}: ${r.days < 0 ? `its date passed ${-r.days} days ago` : `${r.days} days left`} (${niceDay(r.date)}).`,
        b ? (b.autopay ? "It is on autopay, so it may renew at a new price without asking you." : "You pay it by hand, so a lapse is possible.") : `Progress: ${DOC_STATUS[r.status]}. Check the issuing office's own processing time.`);
    }
    if (kind === "budget") {
      const m = monthReport(this.state, thisMonth());
      if (!m.income && !m.rows.some((r) => r.budget)) return say("No income or budget is set yet. Add them on the Budget and tax page.");
      return say(`This month: ${money(m.spent)} spent of ${money(m.income)} income, so ${m.left >= 0 ? `${money(m.left)} is left` : `you are ${money(-m.left)} over`}.`,
        m.over.length ? `Over budget: ${m.over.map((r) => `${r.name} (${money(r.spent)} of ${money(r.budget)})`).join(", ")}.` : "Every category with a budget is within it.");
    }
    if (kind === "grocery") {
      const g = grocerySummary(this.state);
      if (!g.misses.length) return say(`Groceries this month: ${money(g.spentMonth)}. No purchase cost more than another store's price that week.`);
      return say(`You paid ${money(g.missed90)} more than another store charged in the last 90 days.`, ...g.misses.slice(0, 3).map((m) => `${m.name}: ${money(m.paid)} at ${m.store}, ${money(m.alt.price)} at ${m.alt.store}.`));
    }
    if (kind === "tax") {
      const y = yearReport(this.state, new Date().getFullYear());
      return y.tax.length ? say(`${plural(y.tax.length, "tax record")} this year: ${Object.entries(y.taxTotals).map(([k, v]) => `${TAX_TAGS[k]} ${money(v)}`).join(", ")}.`, "Download them with their receipts on the Budget and tax page. These labels sort records; they are not tax advice.") : say("No expense is marked as a tax record this year.");
    }
    if (kind === "due") {
      const due = this.state.bills.map((b) => ({ b, d: billDue(b) })).filter((x) => ["late", "soon"].includes(x.d.state));
      return due.length ? say(...due.map(({ b, d }) => `${CATEGORIES[b.category]}, ${money(b.amount)}: ${d.state === "late" ? `${plural(-d.days, "day")} late` : d.days ? `due in ${plural(d.days, "day")}` : "due today"}.`)) : say("No bill you pay by hand is late or due in the next 7 days.");
    }
    if (kind === "manual") { const m = this.state.bills.filter((b) => !b.autopay); return m.length ? say(`${plural(m.length, "bill")}, ${money(k.manual)} a month in total.`, ...m.map((b) => `${CATEGORIES[b.category]}, ${b.provider}: ${money(b.amount)} ${b.cycle}${b.dueDay ? `, due on day ${b.dueDay}` : ""}.`)) : say("Every bill is on autopay."); }
    const todo = this.findings().slice(0, 3);
    return todo.length ? `<ol>${todo.map((i) => `<li>${esc(i.text)}</li>`).join("")}</ol>` : say("Nothing needs you right now.");
  }

  trustView() {
    const c = this.check;
    return `<h1>Firewall and proof</h1>
      <section class="card"><h2>Try to steal from this vault</h2><p>This runs seven ways of smuggling a real record out, through the same gates every request uses.</p><div class="buttons"><button type="button" class="primary" data-act="attack" id="attack">Test leak attack</button></div>${this.attackHtml(this.attack)}</section>
      <section class="card"><h2>Open Agentic Web check</h2><p>Eleven rules for MVP Profile 0.3, read live from the published files. This is a quick check. Judges use the challenge's own <code>check_site.mjs</code>.</p>
        <form data-form="validate" class="inline"><label>Site to check <input name="url" type="url" placeholder="Leave empty to check this site"></label><button class="primary">Run the check</button></form>
        ${c ? (c.error ? `<p class="warn" role="alert">${esc(c.error)}</p>` : `<p role="status"><b>${c.passed} of ${c.results.length} rules pass</b> for <code>${esc(c.site)}</code></p><ol class="rules">${c.results.map((r) => `<li class="${r.pass ? "pass" : "fail"}"><b>${r.pass ? "Pass" : "Fail"}</b><span>${esc(r.title)} <small>${esc(r.codes)}. ${esc(r.detail)}</small></span></li>`).join("")}</ol>`) : ""}</section>
      <section class="card"><h2>Everything that left this tab</h2><p>Requests to other sites this visit, and any the firewall stopped. The list is not saved.</p><div class="scroll"><table class="list"><thead><tr><th>Time</th><th>To</th><th>How</th><th class="num">Body</th><th>Result</th></tr></thead><tbody id="ledger">${this.ledgerRows()}</tbody></table></div>
      <p class="note">The firewall checks fetch, XHR, beacons, web sockets and the partner bridge. It looks for your exact values, also spaced out, URL-encoded or in base64. It cannot spot a value that was encrypted or reworded, which is why partner requests may hold only two coarse fields.</p></section>
      <section class="card"><h2>Your data</h2><p><a href="#backup">Backup and recovery</a> has backups, checks and how to move to another computer.</p><div class="buttons"><button type="button" data-act="backup"${this.session.open ? "" : " disabled"}>Export encrypted backup</button><label class="button">Restore a backup<input type="file" id="restore" data-change="restore" accept=".json" class="sr"></label><button type="button" class="danger" data-act="erase"${this.saved ? "" : " disabled"}>Erase my vault</button></div></section>`;
  }
  ledgerRows() {
    return this.guard.ledger.slice(0, 40).map((r) => `<tr><td data-h="Time">${r.at.toLocaleTimeString()}</td><td data-h="To"><code>${esc(r.host)}</code></td><td data-h="How">${esc(r.channel)}</td><td data-h="Body" class="num">${r.bytes} B</td><td data-h="Result"><b class="${r.verdict === "sent" ? "up" : "hot"}">${{ blocked: "Blocked", leaked: "Left this device", sent: "Clean, sent" }[r.verdict]}</b>${r.why ? `<small>${esc(r.why)}</small>` : ""}</td></tr>`).join("") || `<tr><td colspan="5">Nothing has left this tab.</td></tr>`;
  }

  // ---------- forms ----------
  billFields(b) {
    return `<div class="fields"><label>Provider <input name="provider" required maxlength="60" value="${esc(b.provider)}"></label><label>Kind <select name="category">${options(CATEGORIES, b.category)}</select></label>
      <label>Amount <input name="amount" type="number" min="0.01" max="99999" step="0.01" required value="${b.amount || ""}"></label><label>Billed <select name="cycle">${options(Object.fromEntries(Object.keys(CYCLES).map((c) => [c, c])), b.cycle)}</select></label>
      <label>Contract ends <input name="renewal" type="date" value="${esc(b.renewal || "")}"></label><label>Day of the month it is due <input name="dueDay" type="number" min="1" max="31" value="${esc(b.dueDay || (b.due ? Number(b.due.slice(8)) : ""))}"></label>
      <label>Account or policy reference <input name="accountRef" maxlength="40" autocomplete="off" value="${esc(b.accountRef)}"></label><label>Where the paper is <input name="location" maxlength="80" value="${esc(b.location || "")}"></label>
      <label>Website to pay it <input name="payUrl" type="url" maxlength="300" placeholder="https://" value="${esc(b.payUrl || "")}"></label>
      <label class="check"><input type="checkbox" name="autopay"${b.autopay ? " checked" : ""}> On autopay</label></div>`;
  }
  readBill(form, base = {}) {
    const f = new FormData(form), t = (k) => String(f.get(k) ?? "").trim();
    const out = { notes: "", portalUser: "", portalPassword: "", ...base, provider: t("provider"), category: t("category"), amount: Number(t("amount")), cycle: t("cycle"), renewal: t("renewal"), dueDay: Number(t("dueDay")) || "", accountRef: t("accountRef"), location: t("location"), payUrl: safeUrl(t("payUrl")), start: base.start || thisMonth(), autopay: f.has("autopay") };
    for (const k of ["notes", "portalUser", "portalPassword"]) if (f.has(k)) out[k] = t(k);
    return out;
  }
  editBill(id) {
    const b = this.bill(id) || draft({}, "");
    return openDialog(`<h2>${id ? "Edit bill" : "Add a bill"}</h2><form data-form="bill" data-id="${esc(id || "")}">${this.billFields(b)}
      <details><summary>Portal sign-in and notes</summary><div class="fields"><label>User name <input name="portalUser" autocomplete="off" value="${esc(b.portalUser || "")}"></label><label>Password <input name="portalPassword" type="password" autocomplete="off" value="${esc(b.portalPassword || "")}"></label><label class="wide">Note <input name="notes" maxlength="300" value="${esc(b.notes || "")}"></label></div></details>
      <h3>Invoices and statements</h3>${this.filesHtml("bill", this.bill(id))}
      <div class="buttons"><button class="primary">Save</button><button type="button" data-close="">Cancel</button>${id ? `<button type="button" class="danger" data-act="delete-bill" data-id="${id}">Delete</button>` : ""}</div></form>`);
  }
  editDoc(id) {
    const d = this.state.documents.find((x) => x.id === id) || { type: "passport", status: "todo" };
    return openDialog(`<h2>${id ? "Edit document" : "Add a document"}</h2><form data-form="doc" data-id="${esc(id || "")}"><div class="fields">
      <label>Kind <select name="type">${options(DOC_TYPES, d.type)}</select></label><label>Expires <input name="expires" type="date" required value="${esc(d.expires || "")}"></label>
      <label>Person <input name="holder" maxlength="60" value="${esc(d.holder || "")}"></label><label>Number <input name="number" maxlength="40" autocomplete="off" value="${esc(d.number || "")}"></label>
      <label>Where the original is <input name="location" maxlength="80" value="${esc(d.location || "")}"></label><label>Progress <select name="status">${options(DOC_STATUS, d.status)}</select></label></div>
      <h3>Scans</h3>${this.filesHtml("doc", this.state.documents.find((x) => x.id === id))}
      <div class="buttons"><button class="primary">Save</button><button type="button" data-close="">Cancel</button>${id ? `<button type="button" class="danger" data-act="delete-doc" data-id="${id}">Delete</button>` : ""}</div></form>`);
  }
  confirm(title, text, yes, no = "Keep it") {
    return openDialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="buttons"><button type="button" class="danger" data-close="yes">${esc(yes)}</button><button type="button" data-close="">${esc(no)}</button></div>`).then((v) => v === "yes");
  }
  async confirmSwitch(c) {
    return (await openDialog(`<h2>Log this switch?</h2><p>This saves your decision in the vault. It contacts nobody.</p><dl class="facts">${Object.entries(this.switchDetails(c)).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl><div class="buttons"><button type="button" class="primary" data-close="yes">Log the switch</button><button type="button" data-close="">Keep looking</button></div>`)) === "yes";
  }
  async addFiles(files) {
    for (const file of files) {
      try { const r = await importFile(file); this.drafts.push(...r.drafts.map((d) => ({ ...d, how: r.how, image: r.image, file: r.drafts.length === 1 && !/\.csv$/i.test(file.name) ? file : null }))); }
      catch (e) { this.toast(e.message); }
    }
    this.render();
  }
  async runMesh(billId, better = false) {
    const plan = this.planFor({ billId, better });
    if (!plan.ok) return this.toast(plan.reason);
    if (await this.askConsent(plan)) await this.execute(plan); else this.toast("Nothing was sent.");
  }

  // ---------- events ----------
  async onClick(event) {
    const el = event.target.closest("[data-act]");
    if (!el || el.disabled) return;
    const id = el.dataset.id, b = this.bill(id), act = el.dataset.act;
    if (this.locked && !["load-demo", "vault", "theme"].includes(act)) return;
    switch (act) {
      case "theme": { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; localStorage.setItem("finsec-theme", t); return this.renderTheme(); }
      case "load-demo": return this.loadDemo();
      case "vault": if (!this.session.open && this.saved && this.state) { this.state = null; this.render(); return $("#unlock-password").focus(); } return this.vaultButton();
      case "go": return this.show(id);
      case "shop": return this.show("mesh", id);
      case "attack": this.attack = null; if (this.view !== "trust") this.show("trust"); await this.runAttack(); return this.render();
      case "autopay": b.autopay = !b.autopay; return this.save();
      case "add-bill": return this.editBill();
      case "edit-bill": return this.editBill(id);
      case "delete-bill": if (await this.confirm("Delete this bill?", "Its offers, references and attached files go too. This cannot be undone.", "Delete bill")) { await this.dropFiles(this.bill(id)); this.state.bills = this.state.bills.filter((x) => x.id !== id); el.closest("dialog")?.close(""); this.save(); } return;
      case "add-doc": return this.editDoc();
      case "edit-doc": return this.editDoc(id);
      case "delete-doc": if (await this.confirm("Delete this document?", "Its scans go too. This cannot be undone.", "Delete document")) { await this.dropFiles(this.state.documents.find((x) => x.id === id)); this.state.documents = this.state.documents.filter((x) => x.id !== id); el.closest("dialog")?.close(""); this.save(); } return;
      case "run-mesh": return this.runMesh(this.mesh.bill);
      case "better": return this.runMesh(id, true);
      case "choose": { const c = this.checkSwitch(id, el.dataset.offer); if (c.ok && await this.confirmSwitch(c)) { this.logSwitch(id, el.dataset.offer); this.toast("Switch logged in your vault."); scrollTo(0, 0); } return; }
      case "switch-undo": delete b.switch; return this.save();
      case "switch-done": Object.assign(b, { provider: b.switch.partner, amount: b.switch.monthly, cycle: "monthly", accountRef: "", portalUser: "", portalPassword: "", renewal: b.switch.contract_months ? addDays(iso(new Date()), Math.round(b.switch.contract_months * 30.4375)) : "" }); b.switch.done = true; delete b.quotes; return this.save();
      case "ics": case "ics-all": { const items = renewals(this.state).filter((r) => r.days >= 0 && (act === "ics-all" || r.id === id)); download(act === "ics-all" ? "finsecretary-renewals.ics" : `finsecretary-${items[0].type}.ics`, "text/calendar;charset=utf-8", makeIcs(items)); return this.toast(`${plural(items.length, "reminder")} exported.`); }
      case "sample-csv": return this.addFiles([new File(["Payee,Category,Amount,Due date,Account,Autopay\nMarigold Streaming,tv,24.99,2027-02-04,MS-20931,yes\nBrindle Life,life insurance,41.00,2027-02-11,BL-7782-1,no\n"], "sample-bills.csv", { type: "text/csv" })]);
      case "drop-draft": this.drafts.splice(Number(id), 1); return this.render();
      case "vision": return this.vision(Number(id));
      case "print": $("#print-area").innerHTML = binderHtml(binderModel(this.state, this.binder)); return window.print();
      case "binder-file": return download("emergency-binder.html", "text/html", binderFile(binderModel(this.state, this.binder)));
      case "drop-contact": this.state.contacts.splice(Number(id), 1); return this.save();
      case "run-grocery": return this.runGrocery([...this.grocery.pick]);
      case "drop-purchase": this.state.groceries = this.state.groceries.filter((p) => p.id !== id); return this.save();
      case "voice": return this.voiceSearch();
      case "ask": this.answer = this.offlineAnswer(id); return this.render();
      case "backup": await this.session.queue; return download(`finsecretary-backup-${iso(new Date())}.json`, "application/json", JSON.stringify({ ...(await storage.read()), files: await storage.files.all() })), this.markBackup(), this.render();
      default: return this.moreClick(act, el, id);
      case "erase": if (await this.confirm("Erase your vault?", "Every record in this browser is deleted for good. Export a backup first if you may want it.", "Erase everything")) { await this.session.queue.catch(() => {}); await storage.clear(); localStorage.removeItem("finsec-last-backup"); this.saved = null; this.session.lock(); this.loadDemo(); } return;
    }
  }
  async vision(i) {
    const d = this.drafts[i], model = this.modelSetup();
    if (!d?.image || !model) return;
    const ok = await openDialog(`<h2>Send this photo to your AI provider?</h2><p>The whole picture goes to <code>${esc(new URL(model.baseUrl).host)}</code>, with everything printed on it: names, addresses and account numbers. The firewall cannot hide parts of a picture.</p><div class="buttons"><button type="button" class="primary" data-close="yes">Send this one photo</button><button type="button" data-close="">Keep it here</button></div>`);
    if (ok !== "yes") return;
    try {
      const picture = await smallImage(d.image);
      this.guard.fileApproved = true;
      this.drafts[this.drafts.indexOf(d)] = { ...(await readWithVision(picture, model, d.source)), how: "Read by your AI model", image: d.image };
    } catch (e) { this.toast(e.message); } finally { this.guard.fileApproved = false; }
    this.render();
  }
  onChange(event) {
    const el = event.target, kind = el.dataset?.change;
    if (!kind || (this.locked && !["restore", "verify-backup"].includes(kind))) return;
    if (kind === "mesh-bill") { this.mesh.bill = el.value; this.mesh.lanes = {}; this.render(); }
    if (kind === "partner") { if (el.checked) this.mesh.off.delete(el.value); else this.mesh.off.add(el.value); }
    if (kind === "doc-status") this.setDocStatus(el.dataset.id, el.value);
    if (kind === "full-refs") { this.binder.fullRefs = el.checked; this.render(); }
    if (kind === "files") this.addFiles([...el.files]);
    if (kind === "grocer") { if (el.checked) this.grocery.off.delete(el.value); else this.grocery.off.add(el.value); }
    if (kind === "pick") { if (el.checked) this.grocery.pick.add(el.value); else this.grocery.pick.delete(el.value); this.render(); }
    if (kind === "pick-add" && el.value) { this.grocery.pick.add(el.value); this.render(); }
    if (kind === "restore" && el.files[0]) this.restore(el.files[0]);
    if (kind === "verify-backup" && el.files[0]) this.verifyBackup(el.files[0]);
    this.docsChange(kind, el);
    this.moreChange(kind, el);
  }
  async restore(file) {
    let backup;
    try { backup = JSON.parse(await file.text()); } catch { /* refused below */ }
    if (typeof backup?.e !== "string") return this.toast("That file is not an encrypted FinSecretary backup.");
    if (this.saved && !(await this.confirm("Replace your vault?", "The backup takes the place of the vault in this browser.", "Replace it"))) return;
    await this.session.queue.catch(() => {});
    await storage.files.clear();
    for (const [id, envelope] of Object.entries(backup.files || {})) if (/^file_[\w-]+$/.test(id) && typeof envelope === "string") await storage.files.put(id, envelope);
    await storage.write(backup.e); this.session.lock(); this.saved = await storage.read(); this.state = null; this.render();
    this.toast("Backup restored. Unlock it with the password it was made with.");
  }
  async onSubmit(event) {
    const form = event.target, kind = form.dataset?.form;
    if (!kind) return;
    event.preventDefault();
    const f = new FormData(form);
    if (kind === "create") return this.createVault(form);
    if (kind === "unlock") return this.unlock(form);
    if (this.locked) return;
    if (kind === "bill") {
      const old = this.bill(form.dataset.id), next = this.readBill(form, old || { id: this.nextId(this.state.bills, "bill") });
      if (old) { if (old.amount !== next.amount || old.category !== next.category || old.cycle !== next.cycle) { delete next.quotes; delete next.switch; } this.state.bills[this.state.bills.indexOf(old)] = next; } else this.state.bills.push(next);
      form.closest("dialog").close(""); return this.save();
    }
    if (kind === "doc") {
      const old = this.state.documents.find((d) => d.id === form.dataset.id), next = { ...Object.fromEntries([...f].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v.trim()])), id: old?.id || this.nextId(this.state.documents, "doc"), files: old?.files || [] };
      if (old) this.state.documents[this.state.documents.indexOf(old)] = next; else this.state.documents.push(next);
      form.closest("dialog").close(""); return this.save();
    }
    if (kind === "draft") {
      const d = this.drafts[Number(form.dataset.i)], b = this.readBill(form, { id: this.nextId(this.state.bills, "bill") });
      let files = [];
      try { if (d?.file) files = [await this.putFile(d.file)]; } catch (e) { this.toast(e.message); }
      if (event.submitter?.value === "expense") this.state.expenses.push({ id: this.nextId(this.state.expenses, "exp"), payee: b.provider, amount: b.amount, date: d?.due || iso(new Date()), category: budgetCat(b.category), tax: "", note: "", files });
      else this.state.bills.push({ ...b, files });
      this.drafts.splice(this.drafts.indexOf(d), 1);
      this.toast(`Saved to your vault${files.length ? ", with the file attached and encrypted" : ""}.`);
      return this.save();
    }
    if (kind === "contact") { this.state.contacts.push({ name: f.get("name").trim(), role: f.get("role").trim(), phone: f.get("phone").trim() }); return this.save(); }
    if (kind === "partner") {
      try {
        const url = partnerUrl(f.get("url")).href;
        if (this.allPartners().some((p) => p.url === url)) throw new Error("That site is already on the list.");
        this.custom.push({ label: new URL(url).host, url, note: "Added by you" }); this.render();
      } catch (e) { this.toast(e.message); }
      return;
    }
    if (kind === "ask-offline") { this.asked = String(f.get("q")).trim(); this.answer = this.asked ? this.routeQuestion(this.asked) : ""; return this.render(); }
    if (kind === "search") { this.query = String(f.get("q")).trim(); return this.show("search"); }
    if (kind === "purchase") {
      const t = (k) => String(f.get(k) ?? "").trim(), name = t("name"), item = matchItem(name), seen = Number(t("seenPrice"));
      this.state.groceries.push({ id: this.nextId(this.state.groceries, "buy"), item, name: item ? ITEM[item].name : name, store: t("store"), price: Number(t("price")), qty: Number(t("qty")) || 1, date: t("date"), ...(seen > 0 && t("seenStore") ? { seen: { store: t("seenStore"), price: seen, date: t("date") } } : {}) });
      this.toast(item ? `Saved as “${ITEM[item].name}”, so prices can be compared.` : "Saved. Name it like the list (such as “Butter”) to compare prices.");
      return this.save();
    }
    if (["expense", "income", "login"].includes(kind)) return this.moreSubmit(kind, form, f);
    if (kind === "validate") {
      const typed = String(f.get("url")).trim();
      try { this.check = await validateSite(typed || new URL("./", location.href).href, !typed); } catch (e) { this.check = { error: e.message }; }
      this.render();
    }
  }
}

installMoney(App);
installBackup(App);
installDocs(App);
App.page = new App();
for (const type of ["dragover", "drop"]) {
  addEventListener(type, (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault(); // a file dropped anywhere never replaces the page
    $("#drop")?.classList.toggle("over", type === "dragover" && !!e.target.closest?.("#drop"));
    if (type === "drop" && App.page.view === "import" && !App.page.locked) App.page.addFiles([...e.dataTransfer.files]);
  });
}
await App.page.start();
