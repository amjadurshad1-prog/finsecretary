// Calendar export (RFC 5545). Titles name the kind of thing only: no holder, number or
// provider, because calendars are often synced to a cloud account or shared.
import { addDays, parseDay } from "./calc.js";
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
const compact = (day) => day.replace(/-/g, "");
function fold(line) { // lines over 75 octets continue on the next line after a space
  const enc = new TextEncoder(); let out = "", size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 74) { out += "\r\n "; size = 1; }
    out += ch; size += n;
  }
  return out;
}
export function makeIcs(items, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FinSecretary//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const item of items) {
    if (parseDay(item.date) === null || item.days < 0) continue; // a past date has nothing left to remind about
    lines.push("BEGIN:VEVENT", `UID:${esc(item.kind)}-${esc(item.id)}-${compact(item.date)}@finsecretary.local`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(item.date)}`, `DTEND;VALUE=DATE:${compact(addDays(item.date, 1))}`,
      `SUMMARY:${esc(`${item.label}: renew by today`)}`, "DESCRIPTION:Open FinSecretary on your own device for the details.", "TRANSP:TRANSPARENT");
    for (const days of [90, 60, 30, 7]) {
      if (item.days < days) continue; // that reminder would already be in the past
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(`${item.label}: ${days} days left`)}`, `TRIGGER:-P${days}D`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
