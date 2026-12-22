// What the agents may do on this page. Each action wraps an App.page operation that the
// page's own buttons use, and returns rounded, unnamed data only.
import { App } from "./js/app.js";
import { SHOPPABLE, CATEGORIES, DOC_STATUS } from "./js/calc.js";
import { inspectJson } from "./js/firewall.js";
import { ITEM_IDS } from "./js/grocery.js";

const object = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const billId = { type: "string", maxLength: 20, description: "A bill_id from list_bills, such as bill_2." };

export function registerActions(actions) {
  const add = (name, effect, description, inputSchema, execute) => actions.register({ name, effect, description, inputSchema, execute });

  add("get_household_overview", "read", "Read the household's totals, renewal counts, savings found and the page's own findings. Amounts are rounded and nobody is named. Changes nothing. Call it first for general questions.",
    object(), () => App.page.overview());
  add("list_bills", "read", "List bills with bill_id, kind, rounded monthly amount, autopay and days until the contract ends. Changes nothing.",
    object({ category: { type: "string", enum: Object.keys(CATEGORIES), description: "Only this kind. Leave out for all." } }), ({ category }) => App.page.listBills(category));
  add("list_renewals", "read", "List documents and contracts that end within a number of days, with dates and renewal progress. Overdue ones have negative days. Changes nothing.",
    object({ within_days: { type: "integer", minimum: 0, maximum: 730, description: "How far ahead to look, such as 90." } }, ["within_days"]), ({ within_days }) => App.page.listRenewals(within_days));
  add("get_offers", "read", "Read the partner offers already collected for one bill, with first-year savings worked out by the page. Contacts nobody. Changes nothing.",
    object({ bill_id: billId }, ["bill_id"]), ({ bill_id }) => App.page.offersFor(bill_id));
  add("open_page", "write", "Show one page of the app to the visitor. Call it only when the visitor asks to see something.",
    object({ page: { type: "string", enum: ["dashboard", "bills", "budget", "mesh", "groceries", "radar", "import", "binder", "trust"], description: "mesh is where bills are shopped, groceries has grocery spend and prices, radar lists renewals, trust has the firewall." } }, ["page"]), ({ page }) => App.page.show(page));
  add("set_renewal_progress", "write", "Record how far along a document's renewal is. Call it only when the visitor asks or says it happened.",
    object({ document_id: { type: "string", maxLength: 20, description: "An id from list_renewals, such as doc_1." }, progress: { type: "string", enum: Object.keys(DOC_STATUS), description: "todo, started, submitted or renewed." } }, ["document_id", "progress"]),
    ({ document_id, progress }) => App.page.setDocStatus(document_id, progress));
  add("shop_bill", "irreversible", "Ask every partner site for a price on one bill at the same time and return their offers. The browser first shows the visitor exactly what will be sent. Sends only the kind of bill and an amount rounded to $5.",
    object({ category: { type: "string", enum: SHOPPABLE, description: "The kind of bill to shop." }, bill_id: { ...billId, description: "Needed only when there are several bills of that kind." }, beat_best_offer: { type: "boolean", description: "True for a second round that asks partners to beat the best offer so far." } }, ["category"]),
    () => { const plan = App.page.approved; App.page.approved = null; return plan ? App.page.execute(plan, { stay: true }) : { ok: false, reason: "The visitor has not approved this request, so nothing was sent." }; });
  add("log_switch", "irreversible", "Save the visitor's chosen offer in the vault as a decision. It contacts nobody. Call it only when the visitor picks an offer.",
    object({ bill_id: billId, offer_id: { type: "string", maxLength: 40, description: "An offer_id from shop_bill or get_offers." } }, ["bill_id", "offer_id"]), ({ bill_id, offer_id }) => App.page.logSwitch(bill_id, offer_id));
  add("get_grocery_spend", "read", "Read grocery spend this month and every purchase where another store charged less for the same item within 7 days, with how much was lost. Changes nothing.",
    object(), () => App.page.grocerySpend());
  add("check_grocery_prices", "irreversible", "Ask every grocer site at once for this week's prices on items from the shared list, and return a table with the cheapest store per item. The browser first shows the visitor what will be sent: item ids only.",
    object({ items: { type: "array", minItems: 1, maxItems: 30, items: { type: "string", enum: ITEM_IDS }, description: "Item ids such as butter_454g. Leave out to price what the household usually buys." } }),
    () => { const plan = App.page.approvedGrocery; App.page.approvedGrocery = null; return plan ? App.page.executeGrocery(plan, { stay: true }) : { ok: false, reason: "The visitor has not approved this request, so nothing was sent." }; });
  add("get_budget", "read", "Read one month's income, spending by category against budget, savings rate, which bills are due, late or paid, and this year's tax-record totals. Amounts are rounded and nobody is named. Changes nothing.",
    object({ month: { type: "string", minLength: 7, maxLength: 7, description: "The month as YYYY-MM. Leave out for this month." } }), ({ month }) => App.page.budgetStatus(month));
  add("mark_bill_paid", "write", "Mark one bill as paid for this month in the vault, or not paid. It pays nothing and contacts nobody. Call it only when the visitor says they paid.",
    object({ bill_id: billId, paid: { type: "boolean", description: "True when the visitor paid it, false to undo." } }, ["bill_id", "paid"]), ({ bill_id, paid }) => App.page.setPaid(bill_id, paid));
  add("list_partner_sites", "read", "List the partner sites the agents may ask: bill suppliers and grocers, with each one's link and whether it is fictional. Contacts nobody.",
    object(), () => ({ ok: true, sites: [...App.page.partners.map((p) => ({ name: p.label, kind: "bill supplier", link: p.url, fictional: p.note === "Fictional" })), ...App.page.grocers.map((p) => ({ name: p.label, kind: "grocer", link: p.url, fictional: p.note === "Fictional" }))] }));
  add("inspect_outbound_json", "read", "Look over a piece of JSON that is about to be sent somewhere and name anything that looks personal: emails, phones, account or policy numbers, names, passwords, exact amounts. Sends nothing.",
    object({ json: { type: "string", maxLength: 8000, description: "The JSON text to look over." } }, ["json"]), ({ json }) => { const found = inspectJson(json); return { looks_personal: found, clean: !found.length, limit: "Pattern matching only. Clean does not prove it is safe." }; });
}
