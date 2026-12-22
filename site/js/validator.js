// The in-app check: 11 rules read live from a site's public files. It is a quick check, not
// the judges' tool. The official one is conformance/check_site.mjs in the challenge's
// repository; the codes shown are its names for the same areas.
import { partnerUrl } from "./mesh.js";

const SECRET = /\b(sk-[A-Za-z0-9_-]{20,}|otk_[\w-]{16,}|gsk_[A-Za-z0-9]{20,}|AIza[\w-]{30,}|hf_[A-Za-z0-9]{20,})\b/;
const WILD = ["to_downstream", "to_upstream", "from_downstream"];

async function read(base, path) {
  try {
    const url = new URL(path, base).href;
    const r = await fetch(url, { credentials: "omit", cache: "no-store" });
    const body = await r.text();
    let json = null;
    try { json = JSON.parse(body); } catch { /* the rule reports it */ }
    // A page can read every header of its own files. For another origin, a readable answer
    // is itself the proof that CORS allows it.
    const cors = new URL(url).origin !== location.origin || r.headers.get("access-control-allow-origin") === "*";
    return { ok: r.ok, status: r.status, json, body, cors };
  } catch (e) { return { ok: false, status: e.message, json: null, body: "", cors: false }; }
}

export async function validateSite(address, own = false) {
  const results = [];
  const rule = (codes, title, pass, detail) => results.push({ n: results.length + 1, codes, title, pass: !!pass, detail });
  const base = own ? new URL("./", address) : new URL("./", partnerUrl(address));
  const m = await read(base, "agent-manifest.json"), man = m.json || {};
  const networks = Array.isArray(man.networks) ? man.networks : [], entry = networks[0] || {};
  const n = entry.hocon ? await read(base, entry.hocon) : { status: "not listed", json: null, body: "", cors: false };
  const links = (await read(base, "links.json")).json?.networks?.[entry.name] || {};
  const items = Array.isArray(n.json?.tools) ? n.json.tools : [];
  const agents = items.filter((t) => !t.class && !t.toolbox), names = items.map((t) => t.name);
  const refs = agents.flatMap((a) => a.tools || []);

  rule("M1", "The manifest is public JSON", m.ok && m.json, m.ok ? "agent-manifest.json was read." : `agent-manifest.json: ${m.status}`);
  rule("M2, N2", "Other sites may read both files (CORS)", m.cors && n.cors, m.cors && n.cors ? "Any origin is allowed." : "Send Access-Control-Allow-Origin: * with the manifest and the network file.");
  rule("M3", "Each network names its front agent and file", networks.length && networks.every((x) => x.name && x.front_man && x.hocon), `${networks.length} network(s) listed.`);
  rule("N1, N4", "The network file is plain data", n.json && !/\$\{[^}]+\}/.test(n.body) && !items.some((t) => t.class), n.json ? "No code and no unresolved values." : `Network file: ${n.status}`);
  rule("N5", "Two or more agents, each with a unique name and a description", agents.length >= 2 && new Set(names).size === names.length && agents.every((a) => a.name && a.function?.description), `${agents.length} agents: ${agents.map((a) => a.name).join(", ") || "none"}.`);
  rule("N6, N7", "The front agent exists and has instructions", agents.some((a) => a.name === entry.front_man && a.instructions), `Front agent: ${entry.front_man || "none"}.`);
  const lost = refs.filter((r) => (typeof r === "string" ? !(names.includes(r) || /^https?:\/\//.test(r) || r in links || /^(website_|action:|site_action)/.test(r)) : !r?.url));
  rule("N8", "Every tool an agent lists can be found", refs.length && !lost.length, lost.length ? `Not found: ${lost.map(String).join(", ")}` : `${refs.length} references found.`);
  const router = man.llm_router || {};
  rule("M4", "It runs on a model the visitor can choose", router.mock !== true && (router.byok_router || router.base_url), router.byok_router || router.base_url || "No router listed.");
  const peers = refs.filter((r) => typeof r === "string" && /^https?:/.test(r)).map((r) => new URL(r).origin), allowed = new Set(man.allowed_peers || []);
  rule("M5, N9", "The peer policy is closed and covers each partner", man.peer_policy?.mode === "closed" && peers.every((p) => allowed.has(p)), `${new Set(peers).size} partner origin(s) listed; all others are refused.`);
  const grounded = (man.actions?.agentTools || []).filter((t) => refs.includes(`website_${t}`));
  rule("N10", "Agents use real site functions", grounded.length || refs.some((r) => r?.url), `${grounded.length} site actions. Facts come from code, not the model.`);
  const loose = agents.some((a) => WILD.some((k) => { const v = a.allow?.[k]?.sly_data; return v === true || (Array.isArray(v) ? v.includes("*") : v && typeof v === "object" && "*" in v); }));
  rule("N11, F1", "No keys in public files and no open-ended private data", n.json && !SECRET.test(m.body + n.body) && !loose, "Scanned for provider keys and wildcard private-data rules.");
  return { site: base.href, results, passed: results.filter((r) => r.pass).length };
}
