# Submission kit

Deadline: January 11, 2027, 11:00 am Eastern. Aim for January 8.
Keep all six sites live until the end of January 18.

## Devpost fields, ready to paste

**Project name:** FinSecretary

**Tagline:** Let agents shop your bills without telling anyone who you are.

**Site URL:** https://finsecretary.pages.dev

**Code:** https://github.com/amjadurshad1-prog/finsecretary

**Built with:** JavaScript, HTML, CSS, Web Crypto, IndexedDB, Cloudflare Pages

### Description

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

## Video script, about 1 minute 45 seconds

The rules ask for your own voice, not an AI voice. Keep it under two minutes, with no music and
no other company's logo. Open the site in a clean browser window with no bookmarks showing.

| Time | Do this | Say this |
| --- | --- | --- |
| 0:00 | Show **Command center** | Hi, I'm Amjad. Shopping around saves money, but every supplier wants your personal details. FinSecretary lets agents shop your bills without saying who you are. |
| 0:15 | **Compare offers**, choose **Internet** | This is a made-up family paying $94.99 for internet. |
| 0:23 | **Review what will be sent** | Before anything leaves, I see it. The name, account and password stay here. Only two facts go: internet, and $95. |
| 0:38 | **Test leak attack** | Now let's try to steal the data, seven ways. All seven are blocked. |
| 0:50 | **Approve and send** | I approve. Three separate websites answer, each with its own agents. They are fictional suppliers for this demo. |
| 1:05 | **Ask them to beat the best offer**, approve | I approve again, and now they compete. All three drop their price, and the best is $69. |
| 1:18 | **Ask the copilot**, choose **What renewal is most risky?** | I can also just ask. It finds a passport that is past its date. This answer comes from rules, so it needs no AI key. |
| 1:30 | **Firewall and proof** | Any supplier can join by publishing two actions, and the firewall is one file anyone can copy. Let agents shop for you, and keep your life private. Thank you. |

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
- [ ] Record the video and set it to Public on YouTube
- [ ] Fill in the Devpost form and press Submit
- [ ] If you used Otari: add your Otari account email and one or two sentences on a problem you hit
