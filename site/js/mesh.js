// The negotiation mesh: ask several partner agent sites for an offer at the same time.
// It speaks the open agentic web's own parts: each partner's agent-manifest.json, then the
// read actions that partner shares through its action bridge, run on the partner's origin.
// No AI model is involved, so prices are never guessed, and no key is needed.
import { ActionBridgeClient } from "../runtime/action-transport.js";
import { buildPayload, checkPayload } from "./firewall.js";
import { SHOPPABLE, monthly, round2, parseDay } from "./calc.js";
import { ITEM_IDS, checkItemsPayload } from "./grocery.js";

export const OPENING = "get_opening_offer";
export const BETTER = "request_better_offer";
export const ITEM_PRICES = "get_item_prices";

const loopback = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

export function partnerUrl(text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { throw new Error("Enter a full address, such as https://partner.example/.well-known/agent-network.json"); }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback(url))) throw new Error("Partner addresses must use https.");
  if (url.username || url.password) throw new Error("Partner addresses cannot hold a user name or password.");
  url.hash = ""; url.search = "";
  return url;
}

async function readJson(url, signal) {
  const response = await fetch(url, { credentials: "omit", cache: "no-store", signal });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status} for its manifest.`);
  const text = await response.text();
  if (text.length > 500000) throw new Error("That manifest is too large.");
  try { return JSON.parse(text); } catch { throw new Error("That address did not return JSON."); }
}

/**
 * Find a partner's manifest. Accepts a discovery file (agent-network.json), an
 * agent-manifest.json, a site folder, or a network URL such as https://site/network_name.
 */
export async function discover(address, signal) {
  const url = partnerUrl(address);
  let base, manifest, wanted = "";
  if (url.pathname.endsWith(".json")) {
    const doc = await readJson(url.href, signal);
    if (typeof doc.manifest === "string") {
      const at = new URL(doc.manifest, url);
      if (at.origin !== url.origin) throw new Error("The discovery file points to another origin, so it was not followed.");
      manifest = await readJson(at.href, signal); base = new URL("./", at).href;
    } else if (Array.isArray(doc.networks)) { manifest = doc; base = new URL("./", url).href; }
    else throw new Error("That file lists no agent networks.");
  } else {
    if (!url.pathname.endsWith("/")) wanted = url.pathname.split("/").pop();
    base = new URL("./", url).href;
    manifest = await readJson(new URL("agent-manifest.json", base).href, signal);
  }
  const network = wanted ? manifest.networks?.find((n) => n.name === wanted) : manifest.networks?.[0];
  if (!network) throw new Error(wanted ? `The manifest has no network named "${wanted}".` : "The manifest lists no networks.");
  if (manifest.actions?.version !== 1 || typeof manifest.actions.bridge !== "string") throw new Error("This site shares no actions, so it cannot quote.");
  const bridge = new URL(manifest.actions.bridge, base);
  if (bridge.origin !== url.origin) throw new Error("The action bridge is on another origin, so it was not opened.");
  return { brand: String(manifest.brand || url.host).slice(0, 60), network: String(network.name), bridge: bridge.href, origin: url.origin };
}

/** A partner's answer is untrusted data: keep known fields, in range, and nothing else. */
export function cleanOffer(raw, partner) {
  if (raw?.ok === false) throw new Error(String(raw.reason || "The partner declined to quote.").slice(0, 200));
  const number = (key, min, max) => {
    const v = raw?.[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Error(`The partner's "${key}" is missing or out of range.`);
    return round2(v);
  };
  const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, n);
  return {
    partner: partner.brand, origin: partner.origin, address: partner.address,
    offer_id: text(raw.offer_id, 40), plan: text(raw.plan, 80),
    monthly: number("monthly", 1, 10000), setup_fee: number("setup_fee", 0, 5000),
    contract_months: number("contract_months", 0, 120), price_lock_months: number("price_lock_months", 0, 120),
    exit_fee: number("exit_fee", 0, 5000), terms: text(raw.terms, 200), fictional: raw.fictional === true,
  };
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(timer));
}

/** Work out what a run would send, without contacting anyone. The consent card shows this. */
export function planRun(bill, partners, competing) {
  if (!SHOPPABLE.includes(bill.category)) return { ok: false, reason: "This kind of bill cannot be shopped. Utilities, telecom and insurance can." };
  if (!partners.length) return { ok: false, reason: "Choose at least one partner." };
  const payload = buildPayload(bill.category, monthly(bill), competing);
  const problems = checkPayload(payload, SHOPPABLE);
  if (problems.length) return { ok: false, reason: problems.join(" ") };
  return { ok: true, billId: bill.id, action: competing === undefined ? OPENING : BETTER, payload, partners: partners.map((p) => ({ ...p })), approved: false, used: false };
}

/** A grocer price check: the item ids, nothing else. */
export function planGrocery(items, partners) {
  if (!partners.length) return { ok: false, reason: "Choose at least one grocer." };
  const payload = { items: [...new Set(items)] };
  const problems = checkItemsPayload(payload);
  if (problems.length) return { ok: false, reason: problems.join(" ") };
  return { ok: true, kind: "grocery", action: ITEM_PRICES, payload, partners: partners.map((p) => ({ ...p })), approved: false, used: false };
}

/** A grocer's answer is untrusted data too: only items that were asked for, at sane prices. */
export function cleanPrices(raw, partner, asked) {
  if (raw?.ok === false) throw new Error(String(raw.reason || "The grocer declined.").slice(0, 200));
  if (!Array.isArray(raw?.prices)) throw new Error("The grocer's answer has no prices.");
  const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, n);
  const prices = [];
  for (const p of raw.prices.slice(0, 30)) {
    if (!asked.includes(p?.item) || !ITEM_IDS.includes(p.item) || prices.some((x) => x.item === p.item)) continue;
    if (typeof p.price !== "number" || !Number.isFinite(p.price) || p.price < 0.05 || p.price > 500) continue;
    prices.push({ item: p.item, price: round2(p.price), deal: text(p.deal, 60) });
  }
  const until = parseDay(raw.valid_until) === null ? "" : raw.valid_until;
  return { partner: partner.brand, origin: partner.origin, address: partner.address, prices, valid_until: until, fictional: raw.fictional === true };
}

async function askOne(plan, partner, progress) {
  const controller = new AbortController();
  let client;
  try {
    return await withTimeout((async () => {
      progress(partner, "manifest");
      const found = { ...(await discover(partner.url, controller.signal)), address: partner.url };
      progress(partner, "bridge", found);
      client = new ActionBridgeClient(found.bridge, found.brand);
      await client.connect(); // a hidden, sandboxed frame on the partner's origin; never a popup
      const catalog = await client.request("catalog");
      const action = Array.isArray(catalog) && catalog.find((a) => a.name === plan.action);
      if (!action) throw new Error(`It does not share "${plan.action}", so it cannot quote here.`);
      if (action.effect !== "read") throw new Error("Its quote action changes something, so it was not called.");
      progress(partner, "asking", found);
      const grocery = plan.kind === "grocery";
      const problems = grocery ? checkItemsPayload(plan.payload) : checkPayload(plan.payload, SHOPPABLE); // checked again at the last moment
      if (problems.length) throw new Error(problems.join(" "));
      const raw = await client.request("execute", { name: plan.action, args: plan.payload, requestId: crypto.randomUUID(), slyData: {} });
      return grocery ? cleanPrices(raw, found, plan.payload.items) : cleanOffer(raw, found);
    })(), 20000, "It did not answer within 20 seconds.");
  } finally { controller.abort(); client?.dispose(); }
}

/** Run an approved plan once, with every partner asked at the same time. */
export async function runPlan(plan, onProgress = () => {}) {
  if (!plan.approved) throw new Error("This request was not approved, so nothing was sent.");
  if (plan.used) throw new Error("An approval covers one request only.");
  plan.used = true;
  const offers = [], failures = [];
  await Promise.all(plan.partners.map(async (partner) => {
    const started = performance.now();
    try {
      const offer = await askOne(plan, partner, onProgress);
      offer.ms = Math.round(performance.now() - started);
      offers.push(offer); onProgress(partner, "done", offer);
    } catch (error) {
      const reason = /Failed to fetch|NetworkError|Load failed/.test(error.message) ? "It could not be reached, or it does not let other sites read its files (CORS)." : error.message;
      failures.push({ partner: partner.label, reason }); onProgress(partner, "failed", { reason });
    }
  }));
  offers.sort((a, b) => (a.monthly ?? 0) - (b.monthly ?? 0));
  return { offers, failures };
}
