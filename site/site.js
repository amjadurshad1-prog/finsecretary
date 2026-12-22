// Mounts the agent runtime in the copilot section and puts this site's own consent cards in
// front of anything that leaves the page or changes the vault for good.
import { App } from "./js/app.js";
import { findLeaks } from "./js/firewall.js";
import { protectedValues } from "./js/demo.js";

const GREETING = "I can shop a bill with partner sites, compare their offers and list what needs renewing. Try: shop my internet bill.";
const status = document.querySelector("#assistant-status");
const focusChat = () => { if (document.activeElement === document.body) document.querySelector("#ns-input")?.focus(); };

/** Ask the visitor before an irreversible action. A refusal throws the site's own reason. */
async function review(fallback, items) {
  const own = items.filter((i) => i.origin === location.origin && ["shop_bill", "log_switch", "check_grocery_prices"].includes(i.action));
  if (own.length && items.length > 1) throw new Error("Nothing ran. Ask for one of these at a time.");
  if (!own.length) return fallback(items);
  const { action, arguments: args } = items[0], page = App.page;
  let yes = false;
  if (action === "shop_bill") {
    page.approved = null;
    const plan = page.planFor({ category: args.category, billId: args.bill_id, better: args.beat_best_offer === true });
    if (!plan.ok) throw new Error(plan.reason);
    yes = await page.askConsent(plan);
    if (yes) page.approved = plan;
  } else if (action === "check_grocery_prices") {
    page.approvedGrocery = null;
    const plan = page.planGroceryFor(args.items);
    if (!plan.ok) throw new Error(plan.reason);
    yes = await page.askGroceryConsent(plan);
    if (yes) page.approvedGrocery = plan;
  } else {
    const check = page.checkSwitch(args.bill_id, args.offer_id);
    if (!check.ok) throw new Error(check.reason);
    yes = await page.confirmSwitch(check);
  }
  focusChat();
  return yes;
}

/** A request an agent wrote to a partner network: refuse it unseen if it holds vault data. */
async function consent(fallback, info) {
  const leaks = findLeaks(info.requestText || "", protectedValues(App.page.state));
  if (leaks.length) { App.page.guard.blocked++; App.page.guard.checked++; App.page.guard.record({ channel: "agent request", host: info.peerOrigin || "partner", bytes: 0, verdict: "blocked", why: leaks[0].label }); App.page.toast("Blocked: the copilot's request held private data."); return "decline"; }
  const answer = fallback(info);
  const cards = document.querySelectorAll("#ns-msgs .ns-consent"), title = cards[cards.length - 1]?.querySelector(".ns-consent-title");
  if (title) { title.tabIndex = -1; title.focus(); }
  const decision = await answer;
  focusChat();
  return decision;
}

try {
  const { boot } = await import("./runtime/index.js");
  const base = new URL("./", import.meta.url).href;
  const { engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
  engine.onActionConfirm = review.bind(null, engine.onActionConfirm);
  engine.onConsent = consent.bind(null, engine.onConsent);
  const needsKey = !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  status.textContent = needsKey ? "To chat, add your AI provider in AI model settings below. Every other feature works without it." : "Copilot connected.";
  const first = document.querySelector("#ns-msgs .ns-msg.bot");
  if (first && !needsKey) first.textContent = GREETING;
  if (App.page.view === "import") App.page.render();
} catch (error) {
  status.textContent = "The copilot could not load. Everything else on this page still works.";
  console.error("Copilot startup failed", error);
}
