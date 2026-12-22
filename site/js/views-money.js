// Budget and tax records, receipts kept in the vault, bill due status, and passwords.
// Installed onto App, so these views use the same state, saving and locking as the rest.
import { CATEGORIES, CYCLES, iso, money, money0, niceDay } from "./calc.js";
import { BUDGET_CATS, TAX_TAGS, billDue, monthName, monthReport, thisMonth, yearCsv, yearReport } from "./budget.js";
import { esc } from "./binder.js";
import { $, download, openDialog, options, plural } from "./dom.js";

const MAX_FILE = 8 * 1024 * 1024;
export const safeUrl = (text) => { try { const u = new URL(String(text).trim()); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ""; } catch { return ""; } };
const host = (url) => { try { return new URL(url).host; } catch { return ""; } };
const toBase64 = async (file) => { const bytes = new Uint8Array(await file.arrayBuffer()); let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
const STATUS = { paid: ["Paid", "auto"], auto: ["Autopay", "auto"], late: ["Late", "late"], soon: ["Due soon", "hand"], later: ["Not due yet", "plain"], none: ["No due day", "plain"] };

export function installMoney(App) {
  Object.assign(App.prototype, {
    // ---------- receipts and scans, sealed in the vault ----------
    async putFile(file) {
      if (file.size > MAX_FILE) throw new Error(`${file.name} is over 8 MB.`);
      const meta = { id: `file_${crypto.randomUUID()}`, name: file.name.slice(0, 120), type: file.type || "application/octet-stream", size: file.size, added: iso(new Date()) };
      const sealed = { ...meta, data: await toBase64(file) };
      if (this.session.open) await this.session.saveFile(meta.id, sealed); else this.memFiles.set(meta.id, sealed); // the demo keeps files in memory only
      return meta;
    },
    async openFile(id) {
      const f = this.session.open ? await this.session.readFile(id) : this.memFiles.get(id);
      if (!f) throw new Error("That file is not in this vault.");
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], { type: f.type }));
      const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
      if (/^(application\/pdf|image\/(png|jpeg))$/.test(f.type)) { a.removeAttribute("download"); a.target = "_blank"; a.rel = "noopener"; }
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    async dropFiles(record) {
      for (const f of record?.files || []) {
        if (this.session.open) await import("./vault.js").then(({ storage }) => storage.files.delete(f.id)).catch(() => {});
        this.memFiles.delete(f.id);
      }
    },
    recordFor(kind, id) {
      const list = { bill: this.state.bills, expense: this.state.expenses, doc: this.state.documents }[kind];
      return list?.find((x) => x.id === id);
    },
    filesHtml(kind, record) {
      if (!record) return `<p class="note">Save first, then attach receipts or scans.</p>`;
      return `<div class="files"><ul class="plain">${(record.files || []).map((f) => `<li><button type="button" class="quiet" data-act="open-file" data-id="${f.id}">${esc(f.name)}</button> <small>${Math.ceil(f.size / 1024)} KB</small> <button type="button" class="quiet danger-text" data-act="drop-file" data-kind="${kind}" data-record="${record.id}" data-id="${f.id}" aria-label="Remove ${esc(f.name)}">Remove</button></li>`).join("")}</ul>
        <label class="button">Attach a receipt or scan<input type="file" class="sr" data-change="attach" data-kind="${kind}" data-id="${record.id}" accept=".pdf,.jpg,.jpeg,.png" multiple></label></div>`;
    },
    async attach(kind, id, files) {
      const record = this.recordFor(kind, id);
      if (!record) return;
      try { for (const file of files) (record.files ||= []).push(await this.putFile(file)); this.toast(`${plural(files.length, "file")} stored, encrypted.`); }
      catch (e) { this.toast(e.message); }
      await this.save();
      const box = document.querySelector("dialog .files");
      if (box) box.outerHTML = this.filesHtml(kind, record);
    },

    // ---------- bills: pay link and this month's status ----------
    billStatusHtml(b) {
      const d = billDue(b);
      if (d.state === "auto") return `<small>Pays itself${d.due ? ` on ${esc(niceDay(d.due))}` : ""}</small>`;
      const [label, cls] = STATUS[d.state];
      const when = d.days === null ? "" : d.state === "late" ? `${-d.days} days late` : d.state === "soon" ? (d.days ? `in ${plural(d.days, "day")}` : "today") : d.due ? niceDay(d.due) : "";
      return `<span class="chip ${cls}">${label}</span>${when ? `<small>${esc(when)}</small>` : ""}`;
    },
    togglePaid(id) { const b = this.bill(id); return this.setPaid(id, !(b?.paid || []).includes(thisMonth())); },
    setPaid(id, paid) {
      if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
      const b = this.bill(id), ym = thisMonth();
      if (!b) return { ok: false, reason: "There is no bill with that id." };
      b.paid = (b.paid || []).filter((m) => m !== ym);
      if (paid) b.paid = [...b.paid, ym].slice(-24);
      this.save();
      return { ok: true, bill_id: id, month: ym, paid: !!paid, note: "Marked in the vault only. Nothing was paid." };
    },
    dueFindings() {
      const out = [];
      for (const b of this.state.bills) {
        const d = billDue(b);
        if (d.state === "late") out.push({ level: "high", tier: "now", text: `${CATEGORIES[b.category]} was due ${plural(-d.days, "day")} ago and is not marked paid.`, view: "bills" });
        else if (d.state === "soon") out.push({ level: "high", tier: "week", text: `${CATEGORIES[b.category]} (${money(b.amount)}) is due ${d.days ? `in ${plural(d.days, "day")}` : "today"}. You pay it by hand.`, view: "bills" });
      }
      for (const r of monthReport(this.state, thisMonth()).over) out.push({ level: "medium", tier: "week", text: `${r.name} is over budget this month: ${money(r.spent)} of ${money(r.budget)}.`, view: "budget" });
      return out;
    },

    // ---------- budget and tax ----------
    budgetStatus(month) {
      if (this.locked) return { ok: false, reason: "The vault is locked. Ask the visitor to unlock it." };
      const ym = /^\d{4}-\d{2}$/.test(month || "") ? month : thisMonth(), r = monthReport(this.state, ym);
      const year = yearReport(this.state, Number(ym.slice(0, 4)));
      return { ok: true, month: ym, income: Math.round(r.income), spent: Math.round(r.spent), left: Math.round(r.left), savings_rate_percent: r.savingsRate,
        categories: r.rows.filter((x) => x.spent || x.budget).map((x) => ({ category: x.name, spent: Math.round(x.spent), budget: x.budget || null, over: x.over })),
        bills_due: this.state.bills.map((b) => ({ kind: CATEGORIES[b.category], ...billDue(b) })).filter((x) => x.state !== "none").map((x) => ({ kind: x.kind, status: x.state, due: x.due, days: x.days })),
        tax_records_this_year: Object.fromEntries(Object.entries(year.taxTotals).map(([k, v]) => [TAX_TAGS[k], Math.round(v)])), note: "Tax labels only sort records. This is not tax advice." };
    },
    budgetView() {
      const ym = this.money.month || thisMonth(), r = monthReport(this.state, ym);
      this.money.month = ym;
      const years = [...new Set([new Date().getFullYear(), ...this.state.expenses.map((e) => Number(e.date.slice(0, 4)))])].sort((a, b) => b - a);
      const year = this.money.year || years[0], y = yearReport(this.state, year);
      const expenses = this.state.expenses.filter((e) => e.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date));
      return `<div class="head"><h1>Budget and tax</h1><label class="month">Month <input type="month" id="budget-month" data-change="month" value="${ym}" max="${thisMonth()}"></label></div>
      <section class="kpis four" aria-label="${esc(monthName(ym))}">
        <article class="kpi"><h2>Income</h2><p class="big">${money(r.income)}</p><p>${plural(this.state.income.length, "source")}</p></article>
        <article class="kpi"><h2>Spent</h2><p class="big">${money(r.spent)}</p><p>Bills, groceries and other spending</p></article>
        <article class="kpi"><h2>${r.left < 0 ? "Over by" : "Left"}</h2><p class="big ${r.left < 0 ? "hot" : "up"}">${money(Math.abs(r.left))}</p><p>${r.income ? `${r.savingsRate}% of income saved` : "Add income to see this"}</p></article>
        <article class="kpi"><h2>Over budget</h2><p class="big ${r.over.length ? "hot" : "up"}">${r.over.length}</p><p>${r.over.length ? r.over.map((x) => esc(x.name)).join(", ") : "Every category is within budget"}</p></article>
      </section>
      <section class="card flush"><table class="list budget"><thead><tr><th>Category</th><th class="num">Spent</th><th class="num">Budget a month</th><th>Used</th></tr></thead><tbody>
        ${r.rows.filter((x) => x.spent || x.budget).map((x) => { const pct = x.budget ? Math.min(100, Math.round((x.spent / x.budget) * 100)) : 0; return `<tr><td data-h="Category"><b>${esc(x.name)}</b></td><td data-h="Spent" class="num">${money(x.spent)}</td>
          <td data-h="Budget" class="num"><input type="number" class="small" id="budget-${x.cat}" data-change="budget" data-id="${x.cat}" min="0" max="100000" step="10" value="${x.budget || ""}" placeholder="None" aria-label="Monthly budget for ${esc(x.name)}"></td>
          <td data-h="Used">${x.budget ? `<span class="meter ${x.over ? "over" : ""}" role="img" aria-label="${x.over ? `${money(-x.left)} over` : `${money(x.left)} left`}"><i style="width:${pct}%"></i></span><small class="${x.over ? "hot" : ""}">${x.over ? `${money(-x.left)} over` : `${money(x.left)} left`}</small>` : "<small>No budget</small>"}</td></tr>`; }).join("")}
        <tr><td colspan="4"><label class="inline-add">Set a budget for <select data-change="budget-add"><option value="">Choose…</option>${Object.entries(BUDGET_CATS).filter(([c]) => !r.rows.find((x) => x.cat === c && (x.spent || x.budget))).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join("")}</select></label></td></tr></tbody></table></section>
      <div class="cols">
        <form class="card" data-form="expense"><h2>Add an expense</h2><div class="fields">
          <label>Paid to <input name="payee" required maxlength="80"></label><label>Amount <input name="amount" type="number" min="0.01" max="999999" step="0.01" required></label>
          <label>Date <input name="date" type="date" required value="${iso(new Date())}"></label><label>Category <select name="category">${options(BUDGET_CATS, "other")}</select></label>
          <label>Tax record <select name="tax">${options(TAX_TAGS, "")}</select></label><label>Note <input name="note" maxlength="200"></label>
          <label class="wide">Receipts <input name="files" type="file" multiple accept=".pdf,.jpg,.jpeg,.png"></label></div>
          <div class="buttons"><button class="primary">Save expense</button></div></form>
        <section class="card"><h2>Income</h2>${this.state.income.length ? `<ul class="plain">${this.state.income.map((i) => `<li class="row"><span><b>${esc(i.source)}</b><small>${money(i.amount)} ${esc(i.cycle)}${i.owner ? `, ${esc(i.owner)}` : ""}</small></span><button type="button" class="quiet" data-act="drop-income" data-id="${i.id}" aria-label="Remove ${esc(i.source)}">Remove</button></li>`).join("")}</ul>` : "<p>No income yet.</p>"}
          <form data-form="income" class="fields"><label>Source <input name="source" required maxlength="80" placeholder="Salary"></label><label>Amount after tax <input name="amount" type="number" min="0.01" step="0.01" required></label>
          <label>Paid <select name="cycle">${options({ monthly: "Monthly", "bi-monthly": "Every two months", weekly: "Weekly", yearly: "Yearly" }, "monthly")}</select></label><label>Whose <input name="owner" maxlength="40"></label><button>Add income</button></form></section>
      </div>
      <section class="card"><h2>${esc(monthName(ym))} expenses</h2>${expenses.length ? `<table class="list"><thead><tr><th>Date</th><th>Paid to</th><th class="num">Amount</th><th>Tax</th><th>Receipts</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${expenses.map((e) => `<tr><td data-h="Date">${niceDay(e.date)}</td><td data-h="Paid to"><b>${esc(e.payee)}</b><small>${esc(BUDGET_CATS[e.category] || "Other")}${e.note ? `. ${esc(e.note)}` : ""}</small></td><td data-h="Amount" class="num">${money(e.amount)}</td><td data-h="Tax">${e.tax ? `<span class="chip auto">${esc(TAX_TAGS[e.tax])}</span>` : ""}</td>
        <td data-h="Receipts">${(e.files || []).map((f) => `<button type="button" class="quiet" data-act="open-file" data-id="${f.id}">${esc(f.name)}</button>`).join("") || "None"}</td><td class="act"><button type="button" class="quiet" data-act="edit-expense" data-id="${e.id}" aria-label="Edit ${esc(e.payee)}">Edit</button></td></tr>`).join("")}</tbody></table>` : "<p>No one-off expenses this month. Bills and groceries are counted on their own.</p>"}</section>
      <section class="card"><div class="head"><h2>Year-end record</h2><label class="month">Year <select data-change="year">${years.map((x) => `<option${x === year ? " selected" : ""}>${x}</option>`).join("")}</select></label></div>
        <p>Every month's spending by category, and every expense you marked as a tax record, with its receipts. Labels only sort your records; they are not tax advice.</p>
        <div class="buttons"><button type="button" class="primary" data-act="year-csv">Download month-by-month (CSV)</button><button type="button" data-act="tax-csv"${y.tax.length ? "" : " disabled"}>Download tax records (CSV)</button><button type="button" data-act="print-year">Print the year</button></div>
        ${this.yearHtml(y)}</section>`;
    },
    yearHtml(y) {
      if (!y.months.length) return "<p>No months to show yet.</p>";
      return `<div class="scroll"><table class="compare year"><thead><tr><th scope="col">Category</th>${y.months.map((m) => `<th scope="col" class="num">${monthName(m, "short")}</th>`).join("")}<th scope="col" class="num">Total</th></tr></thead><tbody>
        ${y.table.map((r) => `<tr><th scope="row">${esc(r.name)}</th>${r.values.map((v) => `<td class="num">${v ? money0(v) : "–"}</td>`).join("")}<td class="num"><b>${money0(r.total)}</b></td></tr>`).join("")}
        <tr class="sum"><th scope="row">Spent</th>${y.spent.map((v) => `<td class="num"><b>${money0(v)}</b></td>`).join("")}<td class="num"><b>${money0(y.totalSpent)}</b></td></tr>
        <tr class="sum"><th scope="row">Income</th>${y.income.map((v) => `<td class="num">${money0(v)}</td>`).join("")}<td class="num"><b>${money0(y.totalIncome)}</b></td></tr></tbody></table></div>
        <h3>Tax records ${y.year}</h3>${y.tax.length ? `<p>${Object.entries(y.taxTotals).map(([k, v]) => `${esc(TAX_TAGS[k])}: <b>${money(v)}</b>`).join(" · ")}</p><ul class="plain">${y.tax.map((e) => `<li>${niceDay(e.date)}, ${esc(e.payee)}, ${money(e.amount)} <span class="chip auto">${esc(TAX_TAGS[e.tax])}</span> ${(e.files || []).map((f) => `<button type="button" class="quiet" data-act="open-file" data-id="${f.id}">${esc(f.name)}</button>`).join("") || "<small>No receipt attached</small>"}</li>`).join("")}</ul>` : "<p>No expenses are marked as tax records this year.</p>"}`;
    },
    editExpense(id) {
      const e = this.state.expenses.find((x) => x.id === id);
      return openDialog(`<h2>Edit expense</h2><form data-form="expense" data-id="${e.id}"><div class="fields">
        <label>Paid to <input name="payee" required maxlength="80" value="${esc(e.payee)}"></label><label>Amount <input name="amount" type="number" min="0.01" step="0.01" required value="${e.amount}"></label>
        <label>Date <input name="date" type="date" required value="${e.date}"></label><label>Category <select name="category">${options(BUDGET_CATS, e.category)}</select></label>
        <label>Tax record <select name="tax">${options(TAX_TAGS, e.tax || "")}</select></label><label>Note <input name="note" maxlength="200" value="${esc(e.note || "")}"></label></div>
        <h3>Receipts</h3>${this.filesHtml("expense", e)}
        <div class="buttons"><button class="primary">Save</button><button type="button" data-close="">Close</button><button type="button" class="danger" data-act="delete-expense" data-id="${e.id}">Delete</button></div></form>`);
    },

    // ---------- passwords ----------
    allLogins() {
      const fromBills = this.state.bills.filter((b) => b.portalUser || b.portalPassword || b.payUrl).map((b) => ({ id: b.id, bill: true, name: `${CATEGORIES[b.category]}, ${b.provider}`, url: b.payUrl || "", user: b.portalUser || "", password: b.portalPassword || "", note: "From the bill" }));
      return [...this.state.logins, ...fromBills];
    },
    keysView() {
      const rows = this.allLogins();
      return `<div class="head"><h1>Passwords</h1><button type="button" class="primary" data-act="add-login">Add a login</button></div>
        <p class="note">Encrypted with your vault. Passwords stay hidden until you reveal or copy them, a copied password is cleared from the clipboard after 30 seconds, and the AI copilot can never read them.</p>
        ${rows.length ? `<div class="card flush"><table class="list"><thead><tr><th>Site</th><th>User name</th><th>Password</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows.map((l) => `<tr>
          <td data-h="Site"><b>${esc(l.name)}</b>${l.url ? `<small><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(host(l.url))}</a></small>` : ""}</td>
          <td data-h="User name">${l.user ? `${esc(l.user)} <button type="button" class="quiet" data-act="copy" data-what="user" data-id="${l.id}" aria-label="Copy user name for ${esc(l.name)}">Copy</button>` : "<small>None</small>"}</td>
          <td data-h="Password">${l.password ? `<code class="secret" id="pw-${l.id}">••••••••</code> <button type="button" class="quiet" data-act="reveal" data-id="${l.id}" aria-label="Show password for ${esc(l.name)}">Show</button><button type="button" class="quiet" data-act="copy" data-what="password" data-id="${l.id}" aria-label="Copy password for ${esc(l.name)}">Copy</button>` : "<small>None</small>"}</td>
          <td class="act"><button type="button" class="quiet" data-act="${l.bill ? "edit-bill" : "edit-login"}" data-id="${l.id}" aria-label="Edit ${esc(l.name)}">Edit</button></td></tr>`).join("")}</tbody></table></div>` : `<section class="card"><p>No logins yet.</p></section>`}
        <p class="note">Family members open this same vault with the master password, or open an encrypted backup on their own device. There is no account or server, so changes do not sync between devices by themselves.</p>`;
    },
    editLogin(id) {
      const l = this.state.logins.find((x) => x.id === id) || {};
      return openDialog(`<h2>${id ? "Edit login" : "Add a login"}</h2><form data-form="login" data-id="${esc(id || "")}"><div class="fields">
        <label>Name <input name="name" required maxlength="80" value="${esc(l.name || "")}" placeholder="Bank"></label><label>Website <input name="url" type="url" maxlength="300" value="${esc(l.url || "")}" placeholder="https://"></label>
        <label>User name <input name="user" maxlength="120" autocomplete="off" value="${esc(l.user || "")}"></label><label>Password <input name="password" type="password" maxlength="200" autocomplete="new-password" value="${esc(l.password || "")}"></label>
        <label class="wide">Note <input name="note" maxlength="200" value="${esc(l.note || "")}"></label></div>
        <div class="buttons"><button class="primary">Save</button><button type="button" data-close="">Cancel</button>${id ? `<button type="button" class="danger" data-act="delete-login" data-id="${id}">Delete</button>` : ""}</div></form>`);
    },
    async copySecret(id, what) {
      const l = this.allLogins().find((x) => x.id === id), value = l?.[what];
      if (!value) return;
      try { await navigator.clipboard.writeText(value); } catch { return this.toast("The browser did not allow copying. Use Show instead."); }
      this.toast(what === "password" ? "Password copied. It is cleared from the clipboard in 30 seconds." : "User name copied.");
      if (what === "password") { clearTimeout(this.clipTimer); this.clipTimer = setTimeout(() => navigator.clipboard.writeText("").catch(() => {}), 30000); }
    },

    // ---------- events from these views ----------
    async moreClick(act, el, id) {
      switch (act) {
        case "open-file": return this.openFile(id).catch((e) => this.toast(e.message));
        case "drop-file": { const r = this.recordFor(el.dataset.kind, el.dataset.record); if (!r) return; await this.dropFiles({ files: r.files.filter((f) => f.id === id) }); r.files = r.files.filter((f) => f.id !== id); await this.save(); const box = document.querySelector("dialog .files"); if (box) box.outerHTML = this.filesHtml(el.dataset.kind, r); return; }
        case "paid": return this.togglePaid(id);
        case "edit-expense": return this.editExpense(id);
        case "delete-expense": { if (!(await this.confirm("Delete this expense?", "Its receipts are deleted too. This cannot be undone.", "Delete expense"))) return; const e = this.state.expenses.find((x) => x.id === id); await this.dropFiles(e); this.state.expenses = this.state.expenses.filter((x) => x.id !== id); el.closest("dialog")?.close(""); return this.save(); }
        case "drop-income": this.state.income = this.state.income.filter((x) => x.id !== id); return this.save();
        case "year-csv": case "tax-csv": { const y = yearReport(this.state, this.money.year || new Date().getFullYear()), c = yearCsv(y); return act === "year-csv" ? download(`spending-${y.year}.csv`, "text/csv;charset=utf-8", "﻿" + c.summary) : download(`tax-records-${y.year}.csv`, "text/csv;charset=utf-8", "﻿" + c.records); }
        case "print-year": { const y = yearReport(this.state, this.money.year || new Date().getFullYear()); $("#print-area").innerHTML = `<h1>${esc(this.state.household)}: spending in ${y.year}</h1>${this.yearHtml(y).replace(/<button[^>]*>([^<]*)<\/button>/g, "$1")}`; return window.print(); }
        case "add-login": return this.editLogin();
        case "edit-login": return this.editLogin(id);
        case "delete-login": if (await this.confirm("Delete this login?", "This cannot be undone.", "Delete login")) { this.state.logins = this.state.logins.filter((x) => x.id !== id); el.closest("dialog")?.close(""); this.save(); } return;
        case "reveal": { const l = this.allLogins().find((x) => x.id === id), code = $(`#pw-${CSS.escape(id)}`); if (!l || !code) return; const shown = code.textContent !== "••••••••"; code.textContent = shown ? "••••••••" : l.password; el.textContent = shown ? "Show" : "Hide"; return; }
        case "copy": return this.copySecret(id, el.dataset.what);
        default: return this.docsClick(act, el, id);
      }
    },
    moreChange(kind, el) {
      if (kind === "attach" && el.files.length) this.attach(el.dataset.kind, el.dataset.id, [...el.files]);
      if (kind === "month" && /^\d{4}-\d{2}$/.test(el.value)) { this.money.month = el.value; this.render(); }
      if (kind === "year") { this.money.year = Number(el.value); this.render(); }
      if (kind === "budget") { const v = Number(el.value); if (v > 0) this.state.budgets[el.dataset.id] = v; else delete this.state.budgets[el.dataset.id]; this.save(); }
      if (kind === "budget-add" && el.value) { this.state.budgets[el.value] = 100; this.save().then(() => document.getElementById(`budget-${el.value}`)?.focus()); }
    },
    async moreSubmit(kind, form, f) {
      const t = (k) => String(f.get(k) ?? "").trim();
      if (kind === "expense") {
        const old = this.state.expenses.find((x) => x.id === form.dataset.id);
        const next = { ...(old || { id: this.nextId(this.state.expenses, "exp"), files: [] }), payee: t("payee"), amount: Number(t("amount")), date: t("date"), category: BUDGET_CATS[t("category")] ? t("category") : "other", tax: TAX_TAGS[t("tax")] !== undefined ? t("tax") : "", note: t("note") };
        try { for (const file of f.getAll("files").filter((x) => x.size)) next.files.push(await this.putFile(file)); } catch (e) { this.toast(e.message); }
        if (old) { this.state.expenses[this.state.expenses.indexOf(old)] = next; form.closest("dialog")?.close(""); } else { this.state.expenses.push(next); this.toast(`Expense saved${next.files.length ? ` with ${plural(next.files.length, "receipt")}` : ""}.`); }
        return this.save();
      }
      if (kind === "income") { this.state.income.push({ id: this.nextId(this.state.income, "inc"), source: t("source"), amount: Number(t("amount")), cycle: CYCLES[t("cycle")] ? t("cycle") : "monthly", owner: t("owner"), start: thisMonth() }); return this.save(); }
      if (kind === "login") {
        const url = t("url") ? safeUrl(t("url")) : "";
        if (t("url") && !url) return this.toast("Enter the website as a full address starting with https://");
        const old = this.state.logins.find((x) => x.id === form.dataset.id), next = { id: old?.id || this.nextId(this.state.logins, "login"), name: t("name"), url, user: t("user"), password: String(f.get("password") ?? ""), note: t("note") };
        if (old) this.state.logins[this.state.logins.indexOf(old)] = next; else this.state.logins.push(next);
        form.closest("dialog").close(""); return this.save();
      }
    },
  });
}

