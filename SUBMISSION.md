# Submission kit

Deadline: January 11, 2027, 11:00 am Eastern. Aim for January 8.
Keep all six sites live until the end of January 18.

## Devpost fields, ready to paste

**Project name:** FinSecretary

**Tagline:** Your private AI secretary for bills and documents. It finds better prices without saying who you are.

**Site URL:** https://finsecretary.pages.dev

**Code:** https://github.com/amjadurshad1-prog/finsecretary

**Video:** https://youtu.be/zQHfhG2BKHE

**Built with:** JavaScript, HTML, CSS, Web Crypto, IndexedDB, Cloudflare Pages

### Description

**What it is**

FinSecretary is a private AI secretary for a family's bills and documents. It asks suppliers
for better prices without saying who you are, warns you when a bill or passport is due, finds
your documents, and keeps your budget and tax records. Your records are stored encrypted in
your own browser. There is no account to create.

**The problem**

Families overpay because shopping around means giving the same personal details to every
supplier. When AI agents start shopping for us, every website will ask them for that data too.

**What it does**

FinSecretary keeps a household's bills and documents in an encrypted vault in the browser. When
you shop a bill, it asks three independent supplier sites for prices at once. Each supplier
gets two facts: the kind of bill, and an amount rounded to $5. You see that exact message
first, and nothing goes until you approve it. Then you can ask the suppliers to beat the best
offer.

A **Test leak attack** button tries seven ways of smuggling a private record out, through the
same gates every request uses. All seven are blocked.

Around that, the app does the family's paperwork: what is due, what expires, where each
document is, groceries bought above another store's price, a budget and a year-end tax pack.

**How it uses the open agentic web**

- Six separate sites: one household app, three suppliers and two grocers. Each publishes its
  own manifest and agent network, and runs its own agents in the browser.
- The app finds suppliers by address and calls their published actions. Anyone can join by
  publishing two read actions, starting from our template.
- Prices, savings and dates come from code. The model only explains them.
- Visitors bring their own AI provider or a local model. Without a key, the buttons and a
  rules-based question box still work.

**What others can reuse**

- `site/js/firewall.js`: one file with no dependencies that checks an agent site's outgoing
  requests against a list of private values.
- `inspect_outbound_json`: a shared action. Any agent site can ask whether some JSON looks
  personal before sending it.
- `partners/template.mjs`: a complete supplier site to start from.

**Limits**

The suppliers and grocers are fictional, so the savings are simulated. The firewall finds
exact values and common encodings, not a value that was reworded or encrypted. Partners can
see an internet address, as any website can.

**New work during the submission period**

I had made an earlier offline page for storing household records before the challenge. This
app was rebuilt from scratch for the challenge in December 2026: the agent network, the five
partner sites, the supplier negotiation, the firewall and consent card, the copilot, and the
documents, budget and grocery tools.

## Video script, 1 minute 51 seconds

The rules ask for your own voice, not an AI voice, and less than two minutes. The captions in
the prepared video match these lines.

| Time | Say this |
| --- | --- |
| 0:00 | Hi, I'm Amjad. This is FinSecretary, a private AI secretary for your family's bills and documents. |
| 0:09 | To find a better price, you normally give every supplier your personal details. |
| 0:16 | FinSecretary asks them for you, without saying who you are. |
| 0:22 | This demo family pays $94.99 a month for internet. |
| 0:28 | Before anything is sent, I see it. The name, account and password stay private. |
| 0:36 | Suppliers see only two facts: internet, and $95. |
| 0:41 | Now let's try to steal the private data, seven ways. |
| 0:47 | All seven are blocked. |
| 0:51 | I approve. Three separate websites answer, each with its own agents. |
| 0:57 | They are fictional suppliers for this demo. |
| 1:02 | I approve again, and now they compete. |
| 1:07 | All three drop their price, and the best is $69. |
| 1:13 | FinSecretary also sorts family documents and shows what is missing. |
| 1:19 | It tracks the budget and tax records. |
| 1:24 | And it shows where groceries cost too much. |
| 1:29 | I can also just ask. It finds a passport that is past its date. |
| 1:37 | Any supplier can join, and our privacy firewall is free for anyone to reuse. |
| 1:45 | FinSecretary: your bills handled, your life private. Thank you. |

## Screenshots

In `screenshots/`. Upload in this order: `2-consent-card.png` (use it as the cover),
`4-leak-attack-blocked.png`, `3-offers.png`, `1-command-center.png`, `6-my-documents.png`,
`5-groceries.png`, `7-budget-and-tax.png`.

## Before you submit

- [x] Open licence in `LICENSE` (MIT)
- [x] Six sites published on six https addresses
- [x] Code published
- [x] Screenshots taken
- [ ] Try one chat with a real AI key
- [x] Record the video and set it to Public on YouTube
- [x] Fill in the Devpost form and press Submit
- [ ] If you used Otari: add your Otari account email and one or two sentences on a problem you hit
