// Backup and recovery: when the last backup was made, checking a backup file without
// touching the vault, restoring, and moving to another computer.
import { iso, niceDay } from "./calc.js";
import { unseal } from "./vault.js";
import { esc } from "./binder.js";
import { openDialog, plural } from "./dom.js";

const LAST = "finsec-last-backup"; // a date only, never vault data

async function askPassword(fileName) {
  let typed = "";
  const answer = await openDialog(`<h2>Check ${esc(fileName)}</h2><p>Type the master password this backup was made with. The backup is opened in memory only; your vault is not changed.</p>
    <form class="fields" data-check-form><label class="wide">Master password <input type="password" name="pw" required autocomplete="current-password"></label>
    <div class="buttons"><button class="primary">Check it</button><button type="button" data-close="">Cancel</button></div></form>`,
  { setup: (d) => d.querySelector("[data-check-form]").addEventListener("submit", (e) => { e.preventDefault(); typed = e.target.pw.value; d.close("ok"); }) });
  return answer === "ok" ? typed : null;
}

export function installBackup(App) {
  Object.assign(App.prototype, {
    backupAge() {
      const last = localStorage.getItem(LAST);
      return last ? Math.max(0, Math.round((Date.parse(iso(new Date())) - Date.parse(last)) / 86400000)) : null;
    },
    markBackup() { localStorage.setItem(LAST, iso(new Date())); },
    backupView() {
      const age = this.backupAge(), demo = this.state?.demo, files = [...(this.state?.expenses || []), ...(this.state?.bills || []), ...(this.state?.documents || [])].reduce((n, r) => n + (r.files?.length || 0), 0);
      const status = demo ? ["demo", "The demo family is never saved", "Create your own vault to keep records. Then back it up here."]
        : age === null ? ["late", "Never backed up", "If this browser's data is cleared, or the computer is lost, every record is gone. Make a backup now."]
        : age > 30 ? ["late", `Last backup ${plural(age, "day")} ago`, `Made on ${niceDay(localStorage.getItem(LAST))}. Records added since then are not in it.`]
        : ["ok", age ? `Last backup ${plural(age, "day")} ago` : "Backed up today", `Made on ${niceDay(localStorage.getItem(LAST))}. The Command center reminds you after 30 days.`];
      const v = this.verified;
      return `<h1>Backup and recovery</h1>
      <section class="card status-${status[0]}"><h2>${esc(status[1])}</h2><p>${esc(status[2])}</p>
        <div class="buttons"><button type="button" class="primary" data-act="backup"${this.session.open ? "" : " disabled"}>Download encrypted backup</button>${demo ? `<button type="button" data-act="vault">Create my vault</button>` : ""}</div>
        <p class="note">One file holds every record and ${plural(files, "attached file")}, all encrypted with your master password. It is saved to your Downloads folder. Copy it to a USB stick or a cloud drive: without the password it cannot be read there.</p></section>
      <div class="cols">
        <section class="card"><h2>Check a backup</h2><p>Make sure a backup file opens before you need it. This reads it in memory and changes nothing.</p>
          <label class="button">Choose a backup file<input type="file" class="sr" data-change="verify-backup" accept=".json"></label>
          ${v ? `<p class="${v.ok ? "up" : "hot"}" role="status"><b>${esc(v.title)}</b><br>${esc(v.detail)}</p>` : ""}</section>
        <section class="card"><h2>Restore</h2><p>Replaces the vault in this browser with a backup. Check the backup first.</p>
          <label class="button">Restore a backup<input type="file" class="sr" data-change="restore" accept=".json"></label></section>
      </div>
      <div class="cols">
        <section class="card"><h2>Move to another computer, or share with family</h2><ol>
          <li>Download an encrypted backup here.</li><li>Copy the file to the other computer, or send it to a family member.</li>
          <li>Open FinSecretary there and choose <b>Restore a backup</b>.</li><li>Unlock it with the same master password.</li></ol>
          <p class="note">There is no account or server, so the two copies do not sync. After changes, send a fresh backup.</p></section>
        <section class="card"><h2>If something goes wrong</h2><ul>
          <li><b>Forgot the master password:</b> nobody can open the vault or its backups, including us. Write the password on paper and keep it with your passports.</li>
          <li><b>Browser data cleared or computer lost:</b> restore your latest backup on any computer.</li>
          <li><b>An emergency, and you are not there:</b> the printed <a href="#binder">emergency binder</a> lists who to call and which bills to keep paying, without passwords.</li></ul></section>
      </div>`;
    },
    async verifyBackup(file) {
      let backup;
      try { backup = JSON.parse(await file.text()); } catch { /* reported below */ }
      if (typeof backup?.e !== "string") { this.verified = { ok: false, title: "Not a FinSecretary backup", detail: `${file.name} is not an encrypted FinSecretary backup file.` }; return this.render(); }
      const password = await askPassword(file.name);
      if (password === null) return;
      try {
        const { data, key } = await unseal(backup.e, password);
        let good = 0, bad = 0;
        for (const envelope of Object.values(backup.files || {})) {
          try { const b = Uint8Array.from(atob(envelope), (c) => c.charCodeAt(0)); await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(16, 28) }, key, b.slice(28)); good++; } catch { bad++; }
        }
        const parts = [plural(data.bills?.length || 0, "bill"), plural(data.documents?.length || 0, "document"), plural(data.expenses?.length || 0, "expense"), plural(data.logins?.length || 0, "login"), plural(good, "attached file")];
        this.verified = bad ? { ok: false, title: "The records open, but some files do not", detail: `${parts.join(", ")}. ${plural(bad, "file")} could not be opened, so that backup may be damaged.` }
          : { ok: true, title: "This backup opens with that password", detail: `It holds ${parts.join(", ")}. Nothing was changed.` };
      } catch { this.verified = { ok: false, title: "That password does not open this backup", detail: "Try the password you used when the backup was made. Nothing was changed." }; }
      this.render();
    },
  });
}
