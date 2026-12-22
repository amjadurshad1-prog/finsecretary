# FinSecretary

**Live demo:** https://finsecretary.pages.dev (open it and press "Load synthetic demo family")

Partner sites, all fictional: [Northlight Switch](https://finsecretary-northlight.pages.dev), [Commons Co-op](https://finsecretary-commons.pages.dev), [Harbour & Quill](https://finsecretary-harbourquill.pages.dev), [Maple Basket Market](https://finsecretary-maplebasket.pages.dev), [Cornerstone Pantry](https://finsecretary-cornerstone.pages.dev)

Your private AI secretary for personal finances, bills and documents. It shops your bills without telling anyone who you are. Built for the
Open Agentic Web Challenge.

Your bills, documents and passwords are encrypted in your own browser. When you shop a bill,
several supplier sites quote at the same time. Each one learns two things: the kind of bill
and an amount rounded to $5. You see that exact message first and choose whether it goes.

## Try it in two minutes

The app opens on a made-up family, so there is nothing to set up.

1. On **Command center**, select **Shop electricity**, then **Review what will be sent**.
2. Compare what stays with what leaves. Select **Test leak attack**, then **Approve and send**.
3. Select **Ask them to beat the best offer**, approve again, and choose an offer.
4. Open **Renewal radar** and export a calendar file. Open **Emergency binder** and print it.
5. Open **Firewall and proof** and run the Open Agentic Web check.

None of that needs a key. To chat, add your AI provider under **Copilot** and say
"Shop my internet bill."

## What is here

| Part | What it does |
| --- | --- |
| Command center | A greeting and one-line briefing, the three things to do first, everything else grouped as Act now, This week, Plan ahead and Save money, six months of spending against income, and the privacy check |
| Mode badge | Always shows whether the page holds demo data or your vault, and whether answers come from rules only, a local AI or an external AI provider |
| Backup and recovery | When the last backup was made, a reminder after 30 days, checking a backup file without touching the vault, restoring, and moving to another computer |
| Shop a bill | Asks several agent sites at once, compares first-year saving, contract, price lock and exit fee, runs a second round, logs your choice |
| My documents | Point it at folders such as Documents or a USB drive (Chrome or Edge on a computer). It reads them on the device, sorts files into kinds such as passport, pay stub, tax slip, notice of assessment, mortgage and insurance, and matches them to family members and years. Search or voice finds them ("salary slip", "find my passport"). A map shows where each important document is, digital and paper, and flags what is missing. The tax pack copies a year's papers into one new folder. Files are never moved, changed or uploaded |
| Install | An Install app button where the browser offers it, so FinSecretary opens in its own window and works offline |
| Budget and tax | Income, a monthly budget per category, what is left or over, and savings rate. One-off expenses with receipts. A year-end table month by month, and tax records with their receipts, as CSV or print. Tax labels sort records; they are not tax advice |
| Receipts | Attach invoices, statements, receipts and scans to bills, expenses and documents. Each file is encrypted with the vault key, and backups carry them |
| Bills | A Pay link to the supplier's site, due day, and this month's status: due soon, late or paid. Late and due-soon bills show on the Command center |
| Passwords | Logins kept in the vault, hidden until shown, copied passwords cleared after 30 seconds. The firewall protects them and the agents cannot read them |
| Groceries | Log what you paid; see where another store charged less that week and how much was lost; ask grocer sites for this week's prices, sending only item ids |
| Search | One box for bills, documents, people and groceries, on the device. The mic uses on-device speech where the browser offers it, and asks first otherwise |
| Firewall | Consent card with the exact JSON, seven live leak attacks, a list of everything that left the tab |
| Renewal radar | 90-day timeline, progress per document, `.ics` export |
| Import | CSV and text PDFs are read on the device. Photos use the file name, or your own AI model if you agree |
| Emergency binder | One printable sheet. Passwords are never on it |
| Copilot | Four agents on your own AI provider or a local model, and a question box that answers from rules with no key at all |

## Reusable parts

- **`site/js/firewall.js`** is one file with no dependencies. Copy it into any agent site to
  check outgoing requests against a list of protected values.
- **`inspect_outbound_json`** is shared with every agent site through the action bridge. Any
  agent can ask it whether some JSON looks personal before sending it.
- **The quote contract** is two read actions. A supplier that shares them can be added in
  FinSecretary by its address alone:

  ```
  get_opening_offer      { category, monthly_amount }
  request_better_offer   { category, monthly_amount, competing_monthly }
  returns { offer_id, plan, monthly, setup_fee, contract_months, price_lock_months, exit_fee, terms }
  ```

  Amounts are multiples of $5. `partners/template.mjs` is a complete supplier site to start from.

## How it fits the Open Agentic Web profile

`agent-manifest.json` and `finsecretary.network.json` are the files the specification defines.
`agent-network.json` and `.well-known/agent-network.json` are small extra discovery files that
point to the manifest. They are not part of the specification.

| Agent | Job |
| --- | --- |
| `household_copilot` | Front agent. Totals, autopay, general questions |
| `savings_scout` | Shops one bill, compares offers, can ask a partner about its terms |
| `renewal_watch` | What ends soon, and renewal progress |

Prices, savings and dates come from code. The model only explains them.

## Build and run

You need Node.js 22 or newer and a copy of the challenge repository.

```shell
git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web
node tools/build.mjs --kit ../agentic-web
node tools/serve.mjs
```

Open http://127.0.0.1:8080/. Run the tests and the official check with:

```shell
node --test tests/
node ../agentic-web/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site
```

## Publish

The six sites need six different https origins, such as six subdomains. Build with the
real addresses, then upload each folder in `dist/` to its own site:

```shell
node tools/build.mjs --kit ../agentic-web --main https://app.example.com --northlight https://northlight.example.com --commons https://commons.example.com --harbourquill https://harbourquill.example.com --maplebasket https://maplebasket.example.com --cornerstone https://cornerstone.example.com
```

Upload hidden files too: `.htaccess` and `.well-known` matter. `.htaccess` (Apache, LiteSpeed)
and `_headers` (Netlify, Cloudflare Pages) let other sites read the agent files. Then run
`check_site.mjs` on the public address, without `--local-site`.

## Limits, stated plainly

- The three suppliers and two grocers are fictional. Grocery prices come from their published lists.
- In Chrome and Edge without on-device speech, voice search sends audio to Google or Microsoft. The app asks first, and counts any vault value spoken aloud as leaked.
- The three suppliers are fictional. Savings are estimates from their published price rules.
- A logged switch is a note. The app cannot sign you up, cancel a supplier or pay a bill.
- Partners can see your internet address, as any website can.
- The firewall finds exact values, also when spaced out, URL-encoded or in base64. It cannot
  find a value that was encrypted or reworded. That is why a partner request has only two
  coarse fields. A browser extension or a hacked device is outside its reach.
- "No vault data detected" is measured by a second check on each request that goes out this
  visit. It finds exact values and common encodings, so it cannot prove that nothing else left. A photo you agree to send is counted separately, because its pixels cannot be scanned.
- If you use the chat, your AI provider sees your messages with known private values swapped
  for labels, plus kinds of bill, rounded amounts and dates.
- AI keys are kept in this browser's `localStorage` by the challenge's reference runtime. They
  are not encrypted by the vault. On a local address the runtime also mirrors them to a cookie.
- There is no password reset.

## Licences

The code is under the MIT licence (`LICENSE`). `site/runtime/` is the challenge's reference
runtime, copied unchanged. `site/vendor/` holds pdf.js (Apache 2.0) and the Plus Jakarta Sans
font (SIL Open Font License). Their licences are in those folders or in `NOTICE.md`.
