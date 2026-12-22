// Small page helpers shared by every view module.
import { esc } from "./binder.js";

export const $ = (s, root = document) => root.querySelector(s);
export const options = (map, chosen) => Object.entries(map).map(([k, v]) => `<option value="${k}"${k === chosen ? " selected" : ""}>${esc(v)}</option>`).join("");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export /** Open a modal dialog and resolve with its returnValue ("" when it is dismissed). */
function openDialog(html, { className = "", setup } = {}) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = `sheet ${className}`;
    dialog.innerHTML = html;
    const heading = $("h2", dialog);
    if (heading) { heading.id = `dialog-${crypto.randomUUID()}`; heading.tabIndex = -1; heading.autofocus = true; dialog.setAttribute("aria-labelledby", heading.id); }
    dialog.addEventListener("click", (e) => { const b = e.target.closest("[data-close]"); if (b) dialog.close(b.dataset.close); });
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue); });
    document.body.append(dialog);
    setup?.(dialog);
    dialog.showModal();
  });
}

