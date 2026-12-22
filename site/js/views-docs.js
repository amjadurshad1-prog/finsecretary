// My documents: folders the family points at, sorted into kinds, found by search or voice.
// Files are read on this device only. The vault keeps the list, encrypted; the files stay where they are.
import { iso, niceDay } from "./calc.js";
import { yearCsv, yearReport } from "./budget.js";
import { LIB_CATS, LIB_TYPES, TYPE, classify, householdPeople, locationMap, taxFiles } from "./library.js";
import { pdfText } from "./importer.js";
import { storage } from "./vault.js";
import { demoReceipt } from "./demo.js";
import { esc } from "./binder.js";
import { $, openDialog, plural } from "./dom.js";

const KEEP = /\.(pdf|jpe?g|png|heic|webp|tiff?|docx?|odt|rtf|txt|xlsx?|csv)$/i;
const SKIP = /^(\.|~\$)|^(node_modules|appdata|\$recycle\.bin|system volume information|windows|program files.*|library|cache|temp|tmp)$/i;
const MAX_FILES = 3000, MAX_DEPTH = 8, MAX_TEXT_BYTES = 12 * 1024 * 1024;
export const canPickFolders = () => typeof window.showDirectoryPicker === "function";

async function allowed(handle, ask, mode = "read") {
  if (!handle?.queryPermission) return false;
  if ((await handle.queryPermission({ mode })) === "granted") return true;
  return ask ? (await handle.requestPermission({ mode })) === "granted" : false;
}

export function installDocs(App) {
  Object.assign(App.prototype, {
    library() { return (this.state.library ||= { folders: [], files: [] }); },
    async folderHandle(id) { return this.memHandles?.get(id) || (await storage.handles.get(id).catch(() => null)); },

    async addFolder() {
      if (!canPickFolders()) return this.toast("This browser cannot open folders. Use Chrome or Edge on a computer, or drag files onto the Import page.");
      let handle;
      try { handle = await window.showDirectoryPicker({ id: "finsec-docs", mode: "read" }); } catch { return; } // cancelled
      const lib = this.library();
      const folder = { id: `fold_${crypto.randomUUID().slice(0, 8)}`, name: handle.name, added: iso(new Date()), scanned: "", count: 0 };
      if (this.session.open) await storage.handles.put(folder.id, handle); else (this.memHandles ||= new Map()).set(folder.id, handle);
      lib.folders.push(folder);
      await this.scanFolder(folder.id, handle);
    },

    async scanFolder(id, given) {
      const lib = this.library(), folder = lib.folders.find((f) => f.id === id);
      const handle = given || (await this.folderHandle(id));
      if (!folder || !handle) return this.toast("That folder is no longer available. Add it again.");
      if (!(await allowed(handle, true))) return this.toast("The browser did not allow reading that folder.");
      const people = householdPeople(this.state), before = new Map(lib.files.filter((f) => f.folder === id).map((f) => [f.path + "/" + f.name, f]));
      const found = [];
      this.docs.scanning = { folder: folder.name, seen: 0 };
      this.render();
      const walk = async (dir, path, depth) => {
        for await (const [name, entry] of dir.entries()) {
          if (found.length >= MAX_FILES) return;
          if (SKIP.test(name)) continue;
          if (entry.kind === "directory") { if (depth < MAX_DEPTH) await walk(entry, path ? `${path}/${name}` : name, depth + 1); continue; }
          if (!KEEP.test(name)) continue;
          const old = before.get(path + "/" + name);
          let file; try { file = await entry.getFile(); } catch { continue; }
          const modified = iso(new Date(file.lastModified));
          if (old && old.size === file.size && old.modified === modified) { found.push(old); continue; } // unchanged: keep, with any category the family chose
          let sorted = classify(name, "", people), words = "";
          if (/\.pdf$/i.test(name) && file.size <= MAX_TEXT_BYTES && (!sorted.type || !sorted.year || !sorted.person)) {
            try {
              const text = await pdfText(file);
              const inside = classify(name, text, people);
              sorted = { type: sorted.type || inside.type, cat: sorted.type ? sorted.cat : inside.cat, year: sorted.year || inside.year, person: sorted.person || inside.person };
              words = text.replace(/\s+/g, " ").trim().slice(0, 300);
            } catch { /* an unreadable PDF is still listed by name */ }
          }
          found.push({ id: `lf_${crypto.randomUUID().slice(0, 12)}`, folder: id, path, name, size: file.size, modified, ...sorted, words, ...(old?.manual ? { type: old.type, cat: old.cat, manual: true } : {}) });
          if (found.length % 20 === 0) { this.docs.scanning.seen = found.length; const p = $("#scan-progress"); if (p) p.textContent = `${found.length} files read so far…`; }
        }
      };
      try { await walk(handle, "", 0); } catch (e) { this.toast(`Stopped reading ${folder.name}: ${e.message}`); }
      lib.files = [...lib.files.filter((f) => f.folder !== id), ...found];
      Object.assign(folder, { scanned: iso(new Date()), count: found.length });
      this.docs.scanning = null;
      const unsure = found.filter((f) => f.cat === "other").length;
      this.toast(`${folder.name}: ${plural(found.length, "file")} sorted${unsure ? `, ${unsure} to look at` : ""}.${found.length >= MAX_FILES ? " Stopped at 3,000 files." : ""}`);
      return this.save();
    },

    async removeFolder(id) {
      const lib = this.library(), folder = lib.folders.find((f) => f.id === id);
      if (!folder || !(await this.confirm(`Stop using ${folder.name}?`, "Its files stay where they are on your computer. They are only taken off this list.", "Remove from list"))) return;
      lib.folders = lib.folders.filter((f) => f.id !== id); lib.files = lib.files.filter((f) => f.folder !== id);
      await storage.handles.delete(id).catch(() => {}); this.memHandles?.delete(id);
      return this.save();
    },

    async openLibFile(id) {
      const f = this.library().files.find((x) => x.id === id);
      if (!f) return;
      let blob;
      if (f.demo) blob = new Blob([Uint8Array.from(atob(demoReceipt(["Demo document: not real", TYPE[f.type]?.name || "Document", f.name, f.person || "", f.year ? `Year: ${f.year}` : ""])), (c) => c.charCodeAt(0))], { type: "application/pdf" });
      else {
        const root = await this.folderHandle(f.folder);
        if (!root || !(await allowed(root, true))) return this.toast("The browser needs your permission to open that folder again.");
        try {
          let dir = root;
          for (const part of f.path ? f.path.split("/") : []) dir = await dir.getDirectoryHandle(part);
          blob = await (await dir.getFileHandle(f.name)).getFile();
        } catch { return this.toast(`${f.name} was moved or deleted. Rescan ${this.library().folders.find((x) => x.id === f.folder)?.name || "the folder"}.`); }
      }
      const url = URL.createObjectURL(blob), viewable = /\.(pdf|jpe?g|png|webp|txt)$/i.test(f.name) || f.demo;
      const a = Object.assign(document.createElement("a"), { href: url, ...(viewable ? { target: "_blank", rel: "noopener" } : { download: f.name }) });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },

    setLibType(id, type) {
      const f = this.library().files.find((x) => x.id === id);
      if (!f) return;
      Object.assign(f, type ? { type, cat: TYPE[type].cat } : { type: "", cat: "other" }, { manual: true });
      this.save();
    },

    libraryFindings() {
      if (!this.library().folders.length) return [];
      const missing = locationMap(this.state).filter((r) => r.missing);
      if (!missing.length) return [];
      return [{ level: "medium", tier: "plan", text: `${plural(missing.length, "important document")} ${missing.length === 1 ? "has" : "have"} no digital copy in your folders: ${missing.slice(0, 3).map((r) => r.label).join("; ")}${missing.length > 3 ? "…" : ""}.`, view: "library" }];
    },

    libraryView() {
      const lib = this.library(), cat = this.docs.cat, counts = {};
      for (const f of lib.files) counts[f.cat] = (counts[f.cat] || 0) + 1;
      const shown = lib.files.filter((f) => !cat || f.cat === cat).sort((a, b) => (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name));
      const map = locationMap(this.state), folderName = (id) => lib.folders.find((x) => x.id === id)?.name || "";
      const year = this.docs.taxYear || new Date().getFullYear() - 1, pack = taxFiles(this.state, year), taxExp = yearReport(this.state, year).tax;
      return `<div class="head"><h1>My documents</h1>${canPickFolders() ? `<button type="button" class="primary" data-act="add-folder">Add a folder</button>` : ""}</div>
      <p class="brief">Point FinSecretary at the folders where your scans live, such as Documents or a USB drive. It reads them on this computer, sorts them, and finds them when you search or ask by voice. Files are never moved, changed or uploaded.</p>
      ${canPickFolders() ? "" : `<section class="card status-late"><h2>This browser cannot open folders</h2><p>Use Chrome or Edge on a Windows or Mac computer. Here you can still drag files onto the <a href="#import">Import</a> page.</p></section>`}
      ${this.docs.scanning ? `<section class="card"><h2>Reading ${esc(this.docs.scanning.folder)}…</h2><p id="scan-progress" role="status">Starting…</p></section>` : ""}
      <section class="card"><h2>Folders</h2>${lib.folders.length ? `<ul class="plain folders">${lib.folders.map((f) => `<li class="row"><span><b>${esc(f.name)}</b><small>${plural(f.count, "file")}${f.scanned ? `, read ${niceDay(f.scanned)}` : ""}${f.demo ? ". Made-up files for the demo" : ""}</small></span>
        ${f.demo ? "" : `<span class="buttons"><button type="button" data-act="scan-folder" data-id="${f.id}">Read again</button><button type="button" class="quiet" data-act="remove-folder" data-id="${f.id}">Remove</button></span>`}</li>`).join("")}</ul>` : "<p>No folders yet. Add the one where you keep scans, such as Documents.</p>"}</section>
      <section class="card"><div class="head"><h2>Where everything is</h2></div><p>The documents a family is asked for most, where the digital copy is, and where the paper is kept.</p>
        <table class="list map"><thead><tr><th>Document</th><th>Digital copy</th><th>Paper copy</th><th><span class="sr">Status</span></th></tr></thead><tbody>
        ${map.map((r) => `<tr><td data-h="Document"><b>${esc(r.label)}</b></td><td data-h="Digital copy">${r.files.length ? `<span class="stack"><button type="button" class="quiet" data-act="open-lib" data-id="${r.files[0].id}">${esc(r.files[0].name)}</button><small>${esc(folderName(r.files[0].folder))}${r.files[0].path ? `/${esc(r.files[0].path)}` : ""}${r.files.length > 1 ? `, and ${r.files.length - 1} more` : ""}</small></span>` : "<small>None found</small>"}</td>
          <td data-h="Paper copy">${r.paper ? esc(r.paper) : "<small>Not recorded</small>"}</td><td>${r.missing ? `<span class="chip late">Missing</span>` : `<span class="chip auto">Found</span>`}</td></tr>`).join("")}</tbody></table></section>
      <section class="card"><h2>Files by kind</h2>
        <div class="filters" role="group" aria-label="Show"><button type="button" class="chip ${cat ? "plain" : "auto"}" data-act="lib-cat" data-id="" aria-pressed="${!cat}">All ${lib.files.length}</button>${Object.entries(LIB_CATS).filter(([c]) => counts[c]).map(([c, n]) => `<button type="button" class="chip ${cat === c ? "auto" : "plain"}${c === "other" ? " unsure" : ""}" data-act="lib-cat" data-id="${c}" aria-pressed="${cat === c}">${esc(n)} ${counts[c]}</button>`).join("")}</div>
        ${shown.length ? `<table class="list"><thead><tr><th>File</th><th>Kind</th><th>Whose</th><th>Year</th></tr></thead><tbody>${shown.slice(0, 200).map((f) => `<tr>
          <td data-h="File"><span class="stack"><button type="button" class="quiet" data-act="open-lib" data-id="${f.id}">${esc(f.name)}</button><small>${esc(folderName(f.folder))}${f.path ? `/${esc(f.path)}` : ""}</small></span></td>
          <td data-h="Kind"><select data-change="lib-type" data-id="${f.id}" aria-label="Kind of document for ${esc(f.name)}"><option value="">Needs a look</option>${LIB_TYPES.map((t) => `<option value="${t.type}"${t.type === f.type ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></td>
          <td data-h="Whose">${esc(f.person || "")}</td><td data-h="Year">${f.year || ""}</td></tr>`).join("")}</tbody></table>${shown.length > 200 ? `<p class="note">Showing 200 of ${shown.length}. Search to find the rest.</p>` : ""}` : "<p>Nothing here yet.</p>"}</section>
      <section class="card"><div class="head"><h2>Tax time pack</h2><label class="month">Tax year <select data-change="tax-year">${[0, 1, 2, 3].map((n) => new Date().getFullYear() - n).map((y) => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label></div>
        <p>Pay stubs, tax slips, returns and receipts from your folders for ${year}, plus every expense you marked as a tax record. Copy them all into one new folder to hand to whoever does your taxes. Nothing is moved.</p>
        <p><b>${plural(pack.length, "file")} from your folders</b>${pack.length ? `: ${pack.slice(0, 6).map((f) => esc(f.name)).join(", ")}${pack.length > 6 ? "…" : ""}` : ""}<br><b>${plural(taxExp.length, "tax record")}</b> with ${plural(taxExp.reduce((n, e) => n + (e.files?.length || 0), 0), "receipt")}.</p>
        <div class="buttons"><button type="button" class="primary" data-act="tax-pack"${(pack.length || taxExp.length) && canPickFolders() ? "" : " disabled"}>Copy the ${year} pack to a folder</button></div>
        <p class="note">Labels only sort your papers. They are not tax advice.</p></section>`;
    },

    async taxPack() {
      const year = this.docs.taxYear || new Date().getFullYear() - 1, pack = taxFiles(this.state, year), y = yearReport(this.state, year);
      const receipts = y.tax.flatMap((e) => (e.files || []).map((f) => ({ ...f, payee: e.payee, date: e.date })));
      if (!(await this.confirm(`Copy the ${year} tax pack?`, `${plural(pack.length, "file")} from your folders, ${plural(receipts.length, "receipt")} from the vault and two summary spreadsheets are copied into a new folder you choose. Your originals stay where they are.`, "Choose a folder"))) return;
      let target;
      try { target = await window.showDirectoryPicker({ id: "finsec-tax", mode: "readwrite" }); } catch { return; }
      const out = await target.getDirectoryHandle(`FinSecretary tax ${year}`, { create: true });
      const used = new Set();
      const put = async (name, blob) => {
        let n = name.replace(/[\\/:*?"<>|]+/g, "-"), i = 1;
        while (used.has(n.toLowerCase())) n = name.replace(/(\.[^.]+)?$/, ` (${++i})$1`);
        used.add(n.toLowerCase());
        const w = await (await out.getFileHandle(n, { create: true })).createWritable(); await w.write(blob); await w.close();
      };
      let copied = 0, skipped = 0;
      for (const f of pack) {
        try {
          if (f.demo) await put(f.name, new Blob([Uint8Array.from(atob(demoReceipt(["Demo document: not real", f.name])), (c) => c.charCodeAt(0))], { type: "application/pdf" }));
          else { const root = await this.folderHandle(f.folder); if (!(await allowed(root, true))) throw new Error("no permission"); let dir = root; for (const p of f.path ? f.path.split("/") : []) dir = await dir.getDirectoryHandle(p); await put(f.name, await (await dir.getFileHandle(f.name)).getFile()); }
          copied++;
        } catch { skipped++; }
      }
      for (const r of receipts) {
        try {
          const data = this.session.open ? await this.session.readFile(r.id) : this.memFiles.get(r.id);
          await put(`${r.date} ${r.payee} - ${r.name}`, new Blob([Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0))], { type: data.type })); copied++;
        } catch { skipped++; }
      }
      const csv = yearCsv(y);
      await put(`tax-records-${year}.csv`, new Blob(["﻿" + csv.records], { type: "text/csv" }));
      await put(`spending-${year}.csv`, new Blob(["﻿" + csv.summary], { type: "text/csv" }));
      this.toast(`Copied ${plural(copied, "file")} and two spreadsheets into “FinSecretary tax ${year}”.${skipped ? ` ${skipped} could not be copied.` : ""}`);
    },

    async docsClick(act, el, id) {
      switch (act) {
        case "add-folder": return this.addFolder();
        case "scan-folder": return this.scanFolder(id);
        case "remove-folder": return this.removeFolder(id);
        case "open-lib": return this.openLibFile(id);
        case "lib-cat": this.docs.cat = id; return this.render();
        case "tax-pack": return this.taxPack().catch((e) => this.toast(e.message));
        case "install": { const p = this.installPrompt; if (!p) return; this.installPrompt = null; $("#install-button").hidden = true; p.prompt(); return; }
      }
      return undefined;
    },
    docsChange(kind, el) {
      if (kind === "lib-type") this.setLibType(el.dataset.id, el.value);
      if (kind === "tax-year") { this.docs.taxYear = Number(el.value); this.render(); }
    },
  });
}

