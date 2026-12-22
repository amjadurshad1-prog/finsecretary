// Grocery spend and missed savings. Plain functions with no page or network.
//
// Prices are compared item by item, for the same size, within a week of the purchase.
// A grocer site is told only which items from this shared list someone wants prices for.
import { daysUntil, iso, round2 } from "./calc.js";

/** The shared list grocers and FinSecretary both use. Ids never change once published. */
export const CATALOG = [
  ["butter_454g", "Butter, 454 g", 5.99, ["butter"]],
  ["milk_4l", "Milk, 4 L", 6.49, ["milk"]],
  ["eggs_12", "Eggs, large, dozen", 4.79, ["egg", "eggs"]],
  ["bread_675g", "Sliced bread, 675 g", 3.49, ["bread", "loaf"]],
  ["bananas_1lb", "Bananas, 1 lb", 0.79, ["banana", "bananas"]],
  ["apples_3lb", "Apples, 3 lb bag", 5.49, ["apple", "apples"]],
  ["potatoes_10lb", "Potatoes, 10 lb bag", 6.99, ["potato", "potatoes"]],
  ["onions_3lb", "Onions, 3 lb bag", 3.49, ["onion", "onions"]],
  ["carrots_2lb", "Carrots, 2 lb bag", 2.49, ["carrot", "carrots"]],
  ["tomatoes_1lb", "Tomatoes, 1 lb", 2.99, ["tomato", "tomatoes"]],
  ["lettuce", "Romaine lettuce, head", 2.79, ["lettuce", "romaine"]],
  ["chicken_breast_1kg", "Chicken breast, 1 kg", 14.99, ["chicken"]],
  ["ground_beef_1lb", "Lean ground beef, 1 lb", 6.49, ["ground beef", "beef", "mince"]],
  ["salmon_450g", "Salmon fillet, 450 g", 12.99, ["salmon", "fish"]],
  ["cheddar_400g", "Cheddar cheese, 400 g", 7.49, ["cheddar", "cheese"]],
  ["yogurt_650g", "Plain yogurt, 650 g", 3.99, ["yogurt", "yoghurt"]],
  ["rice_2kg", "Long-grain rice, 2 kg", 5.99, ["rice"]],
  ["pasta_900g", "Spaghetti, 900 g", 2.99, ["pasta", "spaghetti", "noodles"]],
  ["flour_2_5kg", "All-purpose flour, 2.5 kg", 5.49, ["flour"]],
  ["sugar_2kg", "White sugar, 2 kg", 3.99, ["sugar"]],
  ["cereal_500g", "Oat cereal, 500 g", 5.29, ["cereal", "oats", "cheerios"]],
  ["coffee_925g", "Ground coffee, 925 g", 13.99, ["coffee"]],
  ["orange_juice_1_75l", "Orange juice, 1.75 L", 4.49, ["orange juice", "juice", "oj"]],
  ["peanut_butter_1kg", "Peanut butter, 1 kg", 6.99, ["peanut butter"]],
  ["canned_tomatoes_796ml", "Canned tomatoes, 796 mL", 1.99, ["canned tomatoes", "tinned tomatoes"]],
  ["frozen_peas_750g", "Frozen peas, 750 g", 2.99, ["peas"]],
  ["cooking_oil_3l", "Canola oil, 3 L", 9.99, ["oil", "canola"]],
  ["toilet_paper_12", "Toilet paper, 12 double rolls", 9.99, ["toilet paper", "toilet roll", "tp"]],
  ["dish_soap_740ml", "Dish soap, 740 mL", 3.49, ["dish soap", "dishwashing"]],
  ["laundry_detergent_2l", "Laundry detergent, 2 L", 11.99, ["laundry", "detergent"]],
].map(([id, name, typical, words]) => ({ id, name, typical, words }));
export const ITEM = Object.fromEntries(CATALOG.map((c) => [c.id, c]));
export const ITEM_IDS = CATALOG.map((c) => c.id);
export const WINDOW_DAYS = 7; // a price counts as available within a week of the purchase

/** Find the list item a person means, such as "butter" or "Butter, 454 g". */
export function matchItem(text) {
  const t = ` ${String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `;
  const exact = CATALOG.find((c) => c.name.toLowerCase() === String(text).toLowerCase().trim() || c.id === String(text).trim());
  if (exact) return exact.id;
  let best = "", length = 0; // the longest matching word wins: "peanut butter" beats "butter"
  for (const c of CATALOG) for (const w of c.words) if (t.includes(` ${w} `) && w.length > length) { best = c.id; length = w.length; }
  return best;
}

const key = (p) => p.item || String(p.name || "").toLowerCase().trim();
const label = (p) => ITEM[p.item]?.name || p.name || "Item";
const sameStore = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/** Every price the household knows of: its own purchases, deals it noted, and grocer answers. */
export function knownPrices(state) {
  const out = [];
  for (const p of state.groceries || []) {
    out.push({ key: key(p), store: p.store, price: p.price, date: p.date, source: "you paid" });
    if (p.seen?.price > 0) out.push({ key: key(p), store: p.seen.store, price: p.seen.price, date: p.seen.date || p.date, source: "you saw" });
  }
  for (const q of state.groceryQuotes || []) out.push({ key: q.item, store: q.store, price: q.price, date: q.on, source: "grocer site", fictional: q.fictional });
  return out;
}

/** The best price for one purchase at a different store within the window, or null. */
export function bestAlternative(purchase, prices) {
  let best = null;
  for (const x of prices) {
    if (x.key !== key(purchase) || sameStore(x.store, purchase.store) || !(x.price > 0)) continue;
    const gap = daysUntil(x.date, purchase.date);
    if (gap === null || Math.abs(gap) > WINDOW_DAYS) continue;
    if (!best || x.price < best.price) best = x;
  }
  return best;
}

/** What one purchase cost more than it had to. Zero when nothing cheaper was known. */
export function missedOn(purchase, prices) {
  const alt = bestAlternative(purchase, prices);
  const qty = Math.max(1, Number(purchase.qty) || 1);
  const extra = alt ? round2((purchase.price - alt.price) * qty) : 0;
  return extra > 0 ? { extra, alt } : { extra: 0, alt: null };
}

/** The lowest price the household has seen for each item, whenever and wherever. */
export function priceBook(state) {
  const book = {};
  for (const x of knownPrices(state)) {
    if (!(x.price > 0)) continue;
    const row = book[x.key] ||= { key: x.key, name: ITEM[x.key]?.name || x.key, low: x, paid: [] };
    if (x.price < row.low.price) row.low = x;
    if (x.source === "you paid") row.paid.push(x);
  }
  return Object.values(book).sort((a, b) => a.name.localeCompare(b.name));
}

export function grocerySummary(state, today = iso(new Date())) {
  const prices = knownPrices(state), month = today.slice(0, 7);
  let spentMonth = 0, missedMonth = 0, missed90 = 0;
  const misses = [];
  for (const p of state.groceries || []) {
    const cost = round2(p.price * Math.max(1, Number(p.qty) || 1));
    const age = daysUntil(today, p.date);
    if (p.date?.startsWith(month)) spentMonth += cost;
    const m = missedOn(p, prices);
    if (!m.extra || age === null || age < 0 || age > 90) continue;
    missed90 += m.extra;
    if (p.date.startsWith(month)) missedMonth += m.extra;
    misses.push({ id: p.id, name: label(p), store: p.store, paid: p.price, qty: Math.max(1, Number(p.qty) || 1), date: p.date, ...m });
  }
  misses.sort((a, b) => b.extra - a.extra);
  return { spentMonth: round2(spentMonth), missedMonth: round2(missedMonth), missed90: round2(missed90), misses, count: (state.groceries || []).length };
}

/** Items worth pricing before the next shop: what the household bought in the last 60 days. */
export function usualItems(state, today = iso(new Date())) {
  const ids = new Set();
  for (const p of state.groceries || []) { const age = daysUntil(today, p.date); if (p.item && age !== null && age >= 0 && age <= 60) ids.add(p.item); }
  return [...ids];
}

/** The only shape a grocer request may have: up to 30 ids from the shared list. */
export function checkItemsPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return ["The request is not a plain object."];
  const problems = Object.keys(payload).filter((k) => k !== "items").map((k) => `Field "${k}" is not on the allowlist.`);
  const items = payload.items;
  if (!Array.isArray(items) || !items.length || items.length > 30) problems.push("Send 1 to 30 items.");
  else if (items.some((i) => !ITEM_IDS.includes(i)) || new Set(items).size !== items.length) problems.push("Every item must be one id from the shared list, once.");
  return problems;
}
