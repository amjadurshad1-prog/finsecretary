// FinSecretary outbound firewall. One file, no dependencies, no page code: copy it into any
// agentic website.
//
//   1. buildPayload()  keeps two coarse fields and nothing else (an allowlist).
//   2. checkPayload()  refuses a payload that is not exactly that shape.
//   3. findLeaks()     looks for protected values in any text, also when they are spaced
//                      out, URL-encoded or base64-encoded.
//   4. OutboundGuard   puts 3 in front of fetch, XHR, sendBeacon, WebSocket and the
//                      cross-site action bridge, and keeps a ledger.
//
// The allowlist is what makes partner requests safe: a category from a fixed list and a
// multiple of $5 leave no room for free text. The scan is a second line of defence. It
// cannot recognise a value that was encrypted or paraphrased.
export class LeakBlocked extends Error {
  constructor(message, leaks = []) { super(message); this.name = "LeakBlocked"; this.leaks = leaks; }
}

export const roundTo5 = (amount) => Math.max(5, Math.round(Number(amount) / 5) * 5);

export function buildPayload(category, monthlyAmount, competing) {
  const payload = { category, monthly_amount: roundTo5(monthlyAmount) };
  if (competing !== undefined) payload.competing_monthly = roundTo5(competing);
  return payload;
}

/** Return the reasons a partner payload is not allowed out. An empty list means it may go. */
export function checkPayload(payload, categories) {
  const problems = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return ["The request is not a plain object."];
  for (const key of Object.keys(payload)) {
    if (!["category", "monthly_amount", "competing_monthly"].includes(key)) problems.push(`Field "${key}" is not on the allowlist.`);
  }
  if (!categories.includes(payload.category)) problems.push("The category is not one of the fixed coarse categories.");
  for (const key of ["monthly_amount", "competing_monthly"]) {
    const value = payload[key];
    if (value === undefined && key === "competing_monthly") continue;
    if (!Number.isInteger(value) || value < 5 || value > 10000 || value % 5) problems.push(`"${key}" must be a whole multiple of $5.`);
  }
  return problems;
}

const squash = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every reading of the text that a simple disguise could hide a value in. */
function readings(text) {
  const out = [text];
  try { const d = decodeURIComponent(text.replace(/\+/g, " ")); if (d !== text) out.push(d); } catch { /* not URL-encoded */ }
  if (/\\u[0-9a-f]{4}/i.test(text)) out.push(text.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
  for (const run of text.match(/[A-Za-z0-9+/_-]{8,4096}={0,2}/g) || []) {
    try {
      const bytes = atob(run.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, ""));
      if (/^[\x20-\x7e\r\n\t]+$/.test(bytes)) out.push(bytes);
    } catch { /* not base64 */ }
  }
  return out;
}

/**
 * Find protected values in a text.
 * `secrets` is a list of { label, value }. Values under 3 characters are ignored.
 */
export function findLeaks(text, secrets) {
  const found = new Map();
  const views = readings(String(text)).map((t) => ({ raw: t.normalize("NFKC").toLowerCase(), flat: squash(t) }));
  for (const { label, value } of secrets) {
    const v = String(value ?? "").trim();
    const flat = squash(v);
    if (flat.length < 3) continue;
    // Long values and numbers are found even when spaced out. Short words need word edges,
    // so a holder called "Ann" does not match "annual".
    const compact = flat.length >= 6 && /\d/.test(flat) || flat.length >= 12;
    const word = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(v.normalize("NFKC").toLowerCase())}(?![\\p{L}\\p{N}])`, "u");
    if (views.some((t) => (compact && t.flat.includes(flat)) || word.test(t.raw))) found.set(`${label}:${flat}`, { label, bytes: new TextEncoder().encode(v).length });
  }
  return [...found.values()];
}

/** Find things that look personal without knowing the vault. Other sites can call this. */
export function inspectJson(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const tests = [
    ["email address", /[\w.+-]+@[\w-]+\.[\w.]+/],
    ["phone number", /(?<!\d)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?!\d)/],
    ["card or account number", /(?<![\d.])\d(?:[ -]?\d){7,18}(?![\d.])/],
    ["policy or document reference", /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{2,}(?:-[A-Z0-9]{2,})+\b/],
    ["password-like field", /"(?:password|passwd|pin|secret|token|api_?key|ssn|sin)"\s*:/i],
    ["name or address field", /"(?:(?:first|last|full|holder)_?name|name|address|street|date_of_birth|dob)"\s*:/i],
    ["exact amount (round it first)", /(?<![\d.])\d+\.\d{2}(?!\d)/],
  ];
  return readings(text).flatMap((t) => tests.filter(([, re]) => re.test(t)).map(([name]) => name)).filter((n, i, a) => a.indexOf(n) === i);
}

/** Swap protected values for neutral labels in text that a person typed for the AI model. */
export function maskText(text, secrets) {
  let out = String(text);
  for (const { label, value, mask } of [...secrets].sort((a, b) => String(b.value).length - String(a.value).length)) {
    const v = String(value ?? "").trim();
    if (squash(v).length < 3) continue;
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(v)}(?![\\p{L}\\p{N}])`, "giu"), `[${mask || label}]`);
  }
  return out;
}

async function bodyText(body) {
  if (body === undefined || body === null) return "";
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (typeof Blob !== "undefined" && body instanceof Blob) return body.text();
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const parts = [];
    for (const [k, v] of body) parts.push(k, typeof v === "string" ? v : await v.text());
    return parts.join("\n");
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return new TextDecoder().decode(body);
  throw new LeakBlocked("A streamed request body cannot be checked, so it was not sent.");
}

export class OutboundGuard {
  /** :param secrets: a function that returns the protected values right now. */
  constructor(secrets) {
    this.secrets = secrets;
    this.ledger = [];      // newest first
    this.checked = 0; this.blocked = 0; this.sentBytes = 0; this.leakedBytes = 0;
    this.sharedFiles = 0;  // images the visitor chose to send to their own AI provider
    this.fileApproved = false;
    this.onChange = () => {};
  }
  record(row) {
    this.ledger.unshift({ at: new Date(), ...row });
    this.ledger.length = Math.min(this.ledger.length, 200);
    this.onChange();
  }
  /** Check one outgoing message. Throws LeakBlocked, or counts it as sent. */
  inspect(channel, destination, text, { headers = "", test = false } = {}) {
    this.checked++;
    // A picture's pixels cannot be scanned. One leaves only right after the visitor agreed
    // to send that one file to their own AI provider, and the ledger says so.
    let file = false;
    if (this.fileApproved && /data:image\//.test(text)) {
      this.fileApproved = false; file = true; this.sharedFiles++;
      text = text.replace(/data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+/, "[approved picture]");
    }
    const leaks = findLeaks(`${destination}\n${headers}\n${text}`, this.secrets());
    const bytes = new TextEncoder().encode(text).length;
    let host = destination;
    try { host = new URL(destination, globalThis.location?.href).host || destination; } catch { /* keep it */ }
    if (leaks.length) {
      this.blocked++;
      this.record({ channel, host, bytes, verdict: "blocked", test, why: [...new Set(leaks.map((l) => l.label))].join(", ") });
      throw new LeakBlocked(`Blocked: this request contained ${[...new Set(leaks.map((l) => l.label))].join(", ")}. Nothing was sent.`, leaks);
    }
    // A separate, simpler audit of what is really going out. It shares no code with
    // findLeaks(), so if the scanner above ever misses a value, the shield's count shows it.
    for (const { value } of this.secrets()) {
      const v = String(value ?? "");
      if (v.length >= 6 && `${destination}\n${headers}\n${text}`.includes(v)) this.leakedBytes += new TextEncoder().encode(v).length;
    }
    this.sentBytes += bytes;
    this.record({ channel, host, bytes, verdict: "sent", test, why: file ? "Includes one picture you approved" : "" });
  }
  /** Put the guard in front of every way this page can send data. Call once, before other scripts. */
  install(target = globalThis, { transform } = {}) {
    const guard = this;
    const nativeFetch = target.fetch.bind(target);
    const here = target.location.origin;
    const external = (url) => new URL(url, target.location.href).origin !== here;
    target.fetch = async function guardedFetch(input, init = {}) {
      const request = typeof Request !== "undefined" && input instanceof Request;
      const url = request ? input.url : String(input);
      if (/^(data|blob):/.test(url) || (!external(url) && !init.body && !request)) return nativeFetch(input, init);
      let text = request && init.body === undefined ? await input.clone().text() : await bodyText(init.body);
      if (transform && text && !request) {
        const changed = transform(url, text);
        if (changed !== text) { text = changed; init = { ...init, body: changed }; }
      }
      const headers = [...(request ? input.headers : []), ...new Headers(init.headers || {})].map((h) => h.join(": ")).join("\n");
      guard.inspect("fetch", new URL(url, target.location.href).href, text, { headers });
      return nativeFetch(input, init);
    };
    if (target.navigator?.sendBeacon) {
      const beacon = target.navigator.sendBeacon.bind(target.navigator);
      target.navigator.sendBeacon = (url, data) => {
        if (data && typeof data !== "string" && !(data instanceof URLSearchParams)) return false; // cannot be read in time
        guard.inspect("beacon", String(url), String(data ?? ""));
        return beacon(url, data);
      };
    }
    if (target.XMLHttpRequest) {
      const { open, send, setRequestHeader } = target.XMLHttpRequest.prototype;
      target.XMLHttpRequest.prototype.setRequestHeader = function (name, value) { this.guardHeaders = `${this.guardHeaders || ""}${name}: ${value}\n`; return setRequestHeader.call(this, name, value); };
      target.XMLHttpRequest.prototype.open = function (method, url, ...rest) { this.guardUrl = new URL(url, target.location.href).href; this.guardHeaders = ""; return open.call(this, method, url, ...rest); };
      target.XMLHttpRequest.prototype.send = function (body) {
        if (!/^(data|blob):/.test(this.guardUrl) && (external(this.guardUrl) || body)) {
          if (body && typeof body !== "string") throw new LeakBlocked("This request body cannot be checked, so it was not sent.");
          guard.inspect("xhr", this.guardUrl, body || "", { headers: this.guardHeaders });
        }
        return send.call(this, body);
      };
    }
    if (target.WebSocket) {
      const send = target.WebSocket.prototype.send;
      target.WebSocket.prototype.send = function (data) {
        if (typeof data !== "string") throw new LeakBlocked("Binary socket data cannot be checked, so it was not sent.");
        guard.inspect("websocket", this.url, data);
        return send.call(this, data);
      };
    }
  }
  /** Guard a cross-site action bridge, whose requests travel by postMessage, not fetch. */
  wrapBridge(Client) {
    const guard = this, request = Client.prototype.request;
    Client.prototype.request = function (type, payload = {}) {
      if (type === "execute") guard.inspect("action bridge", this.url, JSON.stringify(payload.args ?? {}));
      return request.call(this, type, payload);
    };
  }
}
