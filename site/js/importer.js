// Turn a dropped file into a draft bill, on this device. CSV and text PDFs are read here.
// A photo has no text to read without an AI model, so its file name gives the draft, unless
// the visitor chooses to send that one picture to their own AI provider.
import { CATEGORIES, CYCLES, parseDay } from "./calc.js";

const WORDS = [
  ["auto_insurance", /\b(auto|car|vehicle|motor)\b.{0,24}\b(insurance|policy|premium)\b|\b(insurance|policy)\b.{0,24}\b(auto|car|vehicle)\b/i],
  ["life_insurance", /\blife (insurance|cover|policy)\b/i],
  ["home_insurance", /\b(home|house|property|tenant|renters?|homeowners?)\b.{0,24}\b(insurance|policy|premium)\b/i],
  ["electricity", /\b(electric(ity)?|hydro|power|kwh|energy)\b/i],
  ["gas", /\b(natural gas|gas)\b/i],
  ["water", /\b(water|sewer|wastewater)\b/i],
  ["internet", /\b(internet|broadband|fibre|fiber|wi-?fi)\b/i],
  ["mobile", /\b(mobile|wireless|cell(ular)?|phone)\b/i],
  ["tv", /\b(tv|cable|streaming|satellite)\b/i],
  ["housing", /\b(rent|mortgage|lease|condo fees?)\b/i],
  ["home_insurance", /\binsurance\b/i],
];
export const guessCategory = (text) => (WORDS.find(([, re]) => re.test(text.replace(/[_-]+/g, " "))) || ["other"])[0];

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function valid(y, mo, d) {
  const day = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return parseDay(day) === null ? "" : day;
}
export function readDate(text) {
  let m = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  if (m) return valid(m[1], m[2], m[3]);
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i.exec(text);
  if (m) return valid(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]);
  m = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d{2})\b/i.exec(text);
  if (m) return valid(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]);
  m = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(text);
  // 03/04/2026 could be March or April, so only an unambiguous one is read.
  if (m && +m[1] > 12) return valid(m[3], m[2], m[1]);
  if (m && (+m[2] > 12 || m[1] === m[2])) return valid(m[3], m[1], m[2]);
  return "";
}
export function readAmount(text) {
  const m = /-?\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|-?\d+(?:\.\d{1,2})?/.exec(String(text ?? "").replace(/[$€£\s]/g, ""));
  const n = m ? Number(m[0].replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 && n < 100000 ? n : 0;
}

export function draft(fields, source, sure = []) {
  return { provider: "", category: "other", amount: 0, cycle: "monthly", due: "", renewal: "", accountRef: "", autopay: false, ...fields, source, sure };
}

/** Read the text of one bill. */
export function parseText(text, source) {
  const flat = text.replace(/[ \t]+/g, " "), sure = [];
  const after = (re) => { const m = re.exec(flat); return m ? m[1].trim() : ""; };
  const amount = readAmount(after(/(?:total amount due|amount due|total due|balance due|please pay|new balance|total)\s*:?\s*((?:[A-Z]{2,3})?\s*[$€£]?\s*[\d,]+\.\d{2})/i));
  const due = readDate(after(/(?:due date|payment due|pay by|due (?:on|by))\s*:?\s*([^\n]{6,30})/i));
  const renewal = readDate(after(/(?:renewal date|renews on|contract ends?|expiry date|expires(?: on)?|policy (?:end|expiry))\s*:?\s*([^\n]{6,30})/i));
  const accountRef = after(/(?:account|policy|customer|reference)\s*(?:no\.?|number|#|id)\s*:?\s*((?=[A-Z0-9 -]*\d)[A-Z0-9][A-Z0-9-]{2,24}(?: \d[A-Z0-9-]*){0,4})/i);
  const provider = (flat.split("\n").map((l) => l.trim()).find((l) => /[A-Za-z]{3}/.test(l) && l.length <= 48 && !/^(bill|invoice|statement|account|page|date|total|amount|receipt)\b/i.test(l)) || "").replace(/\s*(statement|invoice|bill)\s*$/i, "");
  const category = guessCategory(flat);
  for (const [k, v] of Object.entries({ amount, due, renewal, accountRef, provider, category: category !== "other" })) if (v) sure.push(k);
  const cycle = /\b(annual|yearly|per year)\b/i.test(flat) ? "yearly" : /\bquarterly\b/i.test(flat) ? "quarterly" : "monthly";
  return draft({ provider, category, amount, due, renewal, accountRef, cycle, autopay: /\b(auto ?pay|pre-?authori[sz]ed|direct debit)\b/i.test(flat) }, source, sure);
}

/** Read what a file name says, such as "Brightwater-internet-84.50-2027-02-01.jpg". */
export function parseName(name) {
  const stem = name.replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ");
  const due = readDate(stem.replace(/(20\d{2})-(\d{1,2})-(\d{1,2})/, " $1/$2/$3 "));
  const rest = stem.replace(/20\d{2}[-.]\d{1,2}[-.]\d{1,2}/g, " ");
  const amount = readAmount((/(?:^|[^\d])\$?(\d{1,5}\.\d{2})(?!\d)/.exec(rest) || [])[1] || "");
  const provider = rest.replace(/\$?\d[\d.,]*/g, " ").replace(/-+/g, " ").replace(/\b(bill|invoice|receipt|statement|scan|img|image|photo|screenshot)\b/gi, " ").replace(/\s+/g, " ").trim();
  const category = guessCategory(stem);
  return draft({ provider, category, amount, due }, name, [amount && "amount", due && "due", category !== "other" && "category", provider && "provider"].filter(Boolean));
}

export function parseCsvRows(text) {
  const rows = [], src = text.replace(/^\ufeff/, "");
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
export function parseCsv(text, source) {
  const [head = [], ...rows] = parseCsvRows(text);
  const names = head.map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const col = (...options) => names.findIndex((n) => options.some((o) => n.includes(o)));
  const at = {
    provider: col("provider", "payee", "vendor", "company", "merchant", "description"), amount: col("amount", "total", "price", "cost", "debit"),
    category: col("category", "type"), due: col("due", "date"), renewal: col("renew", "expir", "contractend"), cycle: col("cycle", "frequency"),
    ref: col("account", "policy", "reference"), auto: col("auto"),
  };
  if (at.provider < 0 || at.amount < 0) throw new Error("This CSV needs a header row with a provider (or payee) column and an amount column.");
  return rows.slice(0, 200).map((r) => {
    const get = (k) => (at[k] >= 0 ? (r[at[k]] || "").trim() : "");
    const wanted = get("category").toLowerCase().replace(/[^a-z]+/g, "_");
    const category = CATEGORIES[wanted] ? wanted : guessCategory(`${get("category")} ${get("provider")}`);
    const cycle = get("cycle").toLowerCase();
    return draft({
      provider: get("provider"), amount: readAmount(get("amount")), category, due: readDate(get("due")), renewal: readDate(get("renewal")),
      cycle: CYCLES[cycle] ? cycle : "monthly", accountRef: get("ref"), autopay: /^(y|yes|true|1|auto)/i.test(get("auto")),
    }, source, ["provider", "amount"]);
  }).filter((d) => d.amount > 0);
}

let pdfReady;
function loadPdf() { // loaded only when a PDF is dropped; both files ship with this site
  pdfReady ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("../vendor/pdf.min.js", import.meta.url).href;
    script.onload = () => {
      globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.js", import.meta.url).href;
      resolve(globalThis.pdfjsLib);
    };
    script.onerror = () => { pdfReady = null; reject(new Error("The PDF reader could not load.")); };
    document.head.append(script);
  });
  return pdfReady;
}
export async function pdfText(file) {
  const lib = await loadPdf();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    let text = "";
    for (let n = 1; n <= Math.min(doc.numPages, 5); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      let y = null;
      for (const item of content.items) {
        if (y !== null && Math.abs(item.transform[5] - y) > 4) text += "\n";
        text += item.str + (item.hasEOL ? "\n" : " ");
        y = item.transform[5];
      }
      text += "\n";
    }
    return text;
  } finally { doc.destroy(); }
}

export async function importFile(file) {
  if (file.size > 15 * 1024 * 1024) throw new Error(`${file.name} is over 15 MB.`);
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || file.type === "text/csv") {
    const drafts = parseCsv(await file.text(), file.name);
    if (!drafts.length) throw new Error(`${file.name} has no rows with an amount.`);
    return { how: "Read from the CSV on this device", drafts };
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    let text;
    try { text = await pdfText(file); } catch (e) {
      throw new Error(/Password/i.test(e.name) ? `${file.name} is password protected.` : `${file.name} could not be read as a PDF.`);
    }
    if (text.replace(/\s/g, "").length > 20) return { how: "Read from the PDF's text on this device", drafts: [parseText(text, file.name)] };
    return { how: "This PDF is a scan with no text, so only its name was read", drafts: [parseName(file.name)] };
  }
  if (/\.(jpe?g|png)$/.test(name) || /^image\/(png|jpeg)$/.test(file.type)) return { how: "Only the photo's file name was read", drafts: [parseName(file.name)], image: file };
  throw new Error(`${file.name} is not a JPG, PNG, PDF or CSV.`);
}

/** Shrink a photo, so a smaller picture leaves the device. Redrawing also drops its EXIF data. */
export async function smallImage(file, max = 1400) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}
/** Read a bill photo with the visitor's own AI provider. The caller asks them first. */
export async function readWithVision(dataUrl, { baseUrl, key, model }, source) {
  const ask = `Read this bill. Reply with JSON only: {"provider":string,"category":one of ${Object.keys(CATEGORIES).join("|")},"amount":number,"cycle":monthly|quarterly|yearly,"due":"YYYY-MM-DD" or "","renewal":"YYYY-MM-DD" or "","accountRef":string}. Use "" or 0 for anything you cannot read. Do not guess.`;
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST", credentials: "omit",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model, messages: [{ role: "user", content: [{ type: "text", text: ask }, { type: "image_url", image_url: { url: dataUrl } }] }] }),
  });
  if (!response.ok) throw new Error(`Your AI provider answered ${response.status}. The model may not read pictures.`);
  const text = (await response.json()).choices?.[0]?.message?.content || "";
  let got;
  try { got = JSON.parse(/\{[\s\S]*\}/.exec(text)[0]); } catch { throw new Error("The model's answer was not readable. Fill in the draft by hand."); }
  const day = (v) => (parseDay(v) === null ? "" : v);
  return draft({
    provider: String(got.provider || "").slice(0, 60), category: CATEGORIES[got.category] ? got.category : "other", amount: readAmount(got.amount),
    cycle: CYCLES[got.cycle] ? got.cycle : "monthly", due: day(got.due), renewal: day(got.renewal), accountRef: String(got.accountRef || "").slice(0, 40),
  }, source, ["provider", "amount"]);
}
