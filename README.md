# Minitandem

[![tests](https://github.com/avsomg/minitandem/actions/workflows/test.yml/badge.svg)](https://github.com/avsomg/minitandem/actions/workflows/test.yml)

Deutsche Fassung: [README.de.md](README.de.md)

Minitandem is a directory of activities for families with children aged 0 to 6 in canton Fribourg, Switzerland. It is a static web app (interface in English, German and French; the catalogue text is written in English and shown in German and French from checked translations) plus an editorial pipeline that keeps the catalogue checked: bounded model workers research and verify facts, and a deterministic controller with a SQLite queue is the only part allowed to write.

Built by Alex Shamrai, who does not program himself: AI coding agents (Claude Code and Codex) wrote the code from his requirements. He approves the specifications, reads the test reports and decides what goes live. Case study: https://minitandem.ch/projekt/en/

## In one minute

- **The product:** a plain web page with no framework. Its only requests to other sites are the map tiles of the federal geoportal (`wmts.geo.admin.ch`); Google Maps opens only when a visitor asks for directions. Visitors filter cards by age, place and category. Their favourites, notes and visit plans stay in their own browser; family sync is switched off by default, and the server accepts no family data while it is off.
- **The idea behind the pipeline:** a model may read the web and propose, but it never writes. Every claim needs an exact quote from a source the controller captured itself. A second, fresh run judges whether the quote really supports the claim. An editor drafts a change, a third run approves the draft by its hash, and only then does the controller append it to a journal. Missing evidence stays unknown.
- **What you can run without any secret, network or model:** the tests, the build, and a demo that shows the pipeline rejecting a wrong result (`npm run demo`).

```mermaid
flowchart LR
  watch["Source watch and discovery<br/>(plain scripts, no model)"] --> queue[("SQLite queue<br/>leases, attempts,<br/>circuit breaker")]
  queue --> search["Search worker<br/>claims with exact quotes"]
  search --> controller{{"Controller<br/>editorial/workflow.mjs<br/>the only writer"}}
  controller --> queue
  queue --> verify["Verifier<br/>fresh run, judges meaning"]
  verify --> controller
  queue --> editor["Editor<br/>drafts a patch, every field bound to a quote"]
  editor --> controller
  queue --> review["Second verifier<br/>approves the draft by hash"]
  review --> controller
  controller --> journal["Update journal<br/>approved-updates.json"]
  journal --> build["build.mjs<br/>the public site"]
  queue --> qa["QA: unit tests,<br/>browser checks"]
  qa --> gate{"Release check"}
  gate --> owner(["The owner decides<br/>whether to publish"])
```

Disputes between claims go to an arbitrate role before an editor sees them. Nothing is published automatically.

## Roles and models

From [`editorial/agent-policy.json`](editorial/agent-policy.json). The worker provider is set to `claude`, so the Claude column is the current route. The earlier route (OpenAI Codex, used until 8 October 2026) is still in the policy and still selectable.

| Role | What it produces | Claude model (current) | Effort | Effort on critical fields | Earlier route |
| --- | --- | --- | --- | --- | --- |
| search | candidates, field claims | `claude-haiku-5-5` | medium | medium | `gpt-6-luna` |
| verify | receipts, disputes, corrections, claim and patch verdicts | `claude-sonnet-5-5` | low | medium | `gpt-6.1-sol` |
| arbitrate | sourced rulings | `claude-opus-5-5` | medium | high | `gpt-6.1-sol` |
| editor | patch drafts | `claude-sonnet-5-5` | medium | medium | `gpt-6.1-sol` |
| qa | test results | none (code) | none | none | none |
| release | release manifest | none (code) | none | none | none |

A worker is one `claude -p` run with only the Read, WebSearch and WebFetch tools, in a temporary directory, with a fresh context and a JSON schema for the answer. Limits: 4 jobs per run, 30 minutes per batch, 50 tool calls per job, 15-minute leases, 3 attempts before a job needs attention. Three failures of one category on different cards within an hour open a circuit breaker. See [`editorial/OPERATIONS.md`](editorial/OPERATIONS.md) and [`docs/architektur.md`](docs/architektur.md) (German).

## Requirements

- **Node.js 24.12.0 or newer.** Tested with 24.12.0; the version is pinned in [`.nvmrc`](.nvmrc) and used by CI. The queue uses the built-in `node:sqlite` module, which prints an experimental warning.
- **npm**, to install the dependencies of the pipeline (`editorial/package.json`, locked in `editorial/package-lock.json`: five direct dependencies, 31 packages in total). The site, the tests and the build need nothing else.
- **Playwright and axe-core are exact devDependencies**, locked in `package-lock.json`. Run `npm ci` at the repository root for browser checks. Browser binaries are installed separately on CI. Local Playwright installations still work through `MINITANDEM_PLAYWRIGHT_DIR` or `.playwright-path` ([`playwright-loader.mjs`](playwright-loader.mjs)); unit tests, build and demo need no browser.

## Run it

```
npm run setup          # npm ci in editorial/ (needed once)
npm test               # builds the site, then runs every test that can run on a clean clone
npm run demo           # the pipeline rejecting a wrong result, offline, in about a second
npm run build          # the site into .publish/
npm run test:browser   # a slow cold start, age, phone flow, axe, text spacing, plain pages and layout shift (Chromium only); BROWSER_ENGINE=chromium or the default webkit; TEXT_SPACING_WIDE_FONT=1 forces a wide font in the text spacing checks (the Linux runners' fonts are wider than the Mac's)
npm start              # the small service on http://127.0.0.1:8787 (site and health check; family sync is off)
npm run audit:public   # no Cyrillic, no earlier working title, no personal wording, no private contacts; needs a built site (npm run build); CI runs it
npm run links:check    # opens every link of the published cards and records the pages that are gone (editorial/link-status.json); needs the network
npm run scan:public    # secrets, personal paths, contact data outside the catalogue; CI runs it
```

**The demo.** `npm run demo` runs three invented training cards through the real controller code with a temporary queue: a search worker extracts claims with exact quotes from a captured page; the verifier rejects one claim whose quote does not support it; the controller refuses a draft that builds on that claim; a corrected draft is approved and applied; the editorial release gates pass. The web and the models are replaced by recorded answers: the page is a saved file, and the worker answers are fixtures written by hand to follow the worker contract. No model produced them. The QA stage of the release check is queued but not run. Nothing touches the network or the real queue.

**Tests on a clean clone.** `npm test` needs no private state, no network and no model. A few tests check the catalogue against the owner's private research and translation records; on a clean clone they are skipped with a message that starts with `private-only:`. They are:

1. `catalog.test.mjs`: follow-up status decisions cover all sixteen new venues without implying age suitability
2. `catalog.test.mjs`: visitor research covers sixteen venues and preserves provenance for nine enrichments
3. `editorial/corrections.test.mjs`: all thirteen October 2 corrections match the compiled catalogue, not just their status
4. `editorial/corrections.test.mjs`: address fixes keep the original identity source of their external review receipt
5. `editorial/external-pipeline.test.mjs`: the real receipts reconcile with the current published catalogue
6. `editorial/external-review.test.mjs`: every published card enters the external evidence queue without fabricated completion
7. `catalogue-i18n.test.mjs`: the unit and the digest are those of the translation records for every card in both languages

One more test is skipped where no Caddy is installed, on CI as well: `edge-static.test.mjs`, real Caddy with the preview configuration. It runs with `MINITANDEM_CADDY_BIN`. So a clean clone reports eight skipped tests.

Where a check could be split, the part that needs only tracked data stays in the clean-clone suite (for example: every current card is already covered by the tracked external-review baseline, so a build needs no receipts). The build runs with `--public` on a clean clone: the publication gates need the private receipts, so they are skipped and the build output says `publicationGates: skipped`. In the owner's workspace the same command still runs them.

## What is deliberately not in this repository

The full list, with sizes and reasons, is in [`docs/publication-scope.md`](docs/publication-scope.md). In short:

- the job queue and everything the workers produced: artifacts, captured source texts, search candidates, disputes, decisions, external review receipts, submitted corrections;
- generated snapshots of that state (reports) and dated working papers of the first rollout;
- the Russian archive of the first project phase;
- the Vercel account identity of the release (`editorial/release-identity.json`; an example with placeholders is tracked), local machine settings and keys;
- data of a running service (`server-state/`).

## Deployment

The site runs at https://minitandem.ch since 14 October 2026, on a small server (1 vCPU, 2 GB) set up with this `Dockerfile` and `compose.yaml`: the site and the service behind Caddy with automatic HTTPS for `minitandem.ch` and `www.minitandem.ch`, the state on a named volume, no editor key. Family sync and demo-family creation are disabled by default. The state is archived every night (`ops/backup.sh`); a restore from such an archive was rehearsed on 14 October 2026.

The editorial release stage (`editorial/release.mjs publish`) still deploys a tested build to a Vercel project, which is how the earlier Russian version of the site was published; it has not been used for Minitandem. Moving that stage to the server above is open work. `vercel.json` stays in the repository for it, but is no longer part of the build: its header policy is older and weaker than the one the service and Caddy send, and a visitor has no use for it. The single setting `MINITANDEM_FAMILY_SYNC` defaults to off; enabling it requires rebuilding the image and updating the privacy notice. Operations are described in German in [`docs/betrieb.md`](docs/betrieb.md).

## How this was built

Minitandem was built by directing coding agents. OpenAI Codex wrote the code until 8 October 2026; Claude Code has done so since then. From 15 October 2026 Codex again takes written tasks, for example the fixes from its own review; Claude Code checks and merges that work. The decisions behind the project, with dates and reasons, are in [`docs/decisions.md`](docs/decisions.md). The owner sets the rules, decides what is published and checks results through tests and process. He does not write the code himself, and this repository does not pretend otherwise.

The history of this repository starts at its first commit. The work before it happened in a private project, which is not part of this history. One internal identifier in `editorial/project-id.mjs` still carries the value of an earlier working title; changing it would make stored state stop validating, so it is kept and exempted in the audit.

## What this repository does not show

It does not show how many people use the site, how much traffic it has, how accurate the catalogue is or how complete. Each card shows when it was checked and what is still unconfirmed; the coverage figures in `editorial/canton-coverage.generated.json` say what has been searched, not that a search is complete. Since 14 October 2026 the catalogue lists organisation contacts only: no mobile numbers, no private persons. A card without a contact points to its sources (see `docs/publication-scope.md`).

## Layout

- Catalogue: `data.js` is the base; `data-reviewed.js` (approved updates, generated), `data-practical.js` (venue registry), `data-geo.js` (address points, generated) and `regions.js` sit on top of it. `data-de.js` and `data-fr.js` hold the German and French card texts: per card the digest of the English it was translated from and the translated strings (generated by `node scripts/compile-catalogue-i18n.mjs` from the private, checked translation records). The app loads only the file of the chosen language; a card whose English changed after translation, for example through an approved update, is shown in English until it is translated again, and the build reports how many cards that concerns. `data-towns.js` holds one centre point per town for the straight-line distances and "Nearest first" (generated by `node scripts/compile-towns.mjs` from the federal geoportal; it needs the network). Current counts are in the generated `editorial/profile.json`; coverage by municipality is in `editorial/canton-coverage.generated.json`. No total is repeated here so that it cannot go stale.
- Daycare tab: `data-childcare.js` holds the preschool places of the canton's open list (crèches, half-day crèches, family day care, playgroups, maternelles) with the facts a second reading confirmed, each with the pages it rests on, and the rules of the communes and regional bodies. It is generated by `node scripts/compile-childcare.mjs <folder>` from the private childcare records, which stay outside this repository; the script stops at a fact without a confirmed verdict and never writes quotes, notes or contacts other than the website. The app loads the file the first time the tab is opened. Its German and French texts go from `<folder>/translations/de.json` and `fr.json` into `data-childcare-de.js` and `data-childcare-fr.js`, loaded with the tab in that language: per text the digest of the English it was translated from, so that a text whose English has changed is shown in English until it is translated again. `--export-texts <file>` lists the published English texts with their ids for the translators. Every published text has a current German and French translation (October 2026). Next to the tab, four guides for parents (`content/daycare/<slug>.<lang>.md`, checked texts in English, German and French) become plain pages without script (`daycare-guides.mjs`): English at `daycare/<slug>/`, German and French at `daycare/<slug>/de/` and `daycare/<slug>/fr/`. The tab links the guides of the interface language, in one line under its introduction that opens the list.
- Interface (plain scripts, no framework; map tiles are the only outside requests): `index.html`, `styles.css`, and one file per concern. `i18n.js` with `strings-en.js`, `strings-de.js`, `strings-fr.js`; `catalogue.js` (filters, search, sorting); `data-holidays.js` (the school and public holidays of canton Fribourg that the week view and the day filters mark, copied from fr.ch; each date with its source in `docs/holidays-sources.md`, and `maintain.mjs` warns 60 days before the data ends); `catalogue-i18n.js` (German and French card texts over the English cards); `store.js` and `storage-migration.js` (the visitor's own records in the browser); `sync.js` (family sync, disabled by default); `exports.js`; `planning.js` and `exchange.js`; `format.js`, `views.js`, `toast.js`, `map.js` (loaded when the map is opened) and `app.js`; for the Daycare tab `childcare.js` (filters, distances, renewal dates) and `childcare-views.js` (its markup). `ui-files.mjs` lists them; `sw.js` is the service worker.
- Build: `node build.mjs` writes the site to `.publish/` (page, scripts, one plain page per card and language under `places/` (English at `places/<id>/`, German and French at `places/<id>/de/` and `places/<id>/fr/`), the Daycare guides under `daycare/`, `sitemap.xml`, `research.md`, and for search engines and assistants `catalogue.json` (the published cards in English, without contacts) and `llms.txt`; each place page carries a schema.org JSON-LD block). `site.mjs` holds the public origin.
- Service: `server.mjs` is the small service behind the API and the health check; on the server Caddy serves the built files from its own image (since 20 October 2026), and locally the service serves them too. Family sync and correction submissions are disabled by default. On the owner's machine it also serves the editor panel (`editorial/admin.html`). `GET /healthz` answers without a key and names the running build (catalogue revision, date of the latest review, deployed commit).
- Editorial pipeline: `editorial/`; see `editorial/OPERATIONS.md` and `editorial/METHOD.md`.
- Demo: `demo/`. Container and server files: `Dockerfile`, `compose.yaml`, `docker/`, `ops/`. Documents: `docs/`.
- Design: `design/minitandem-mockup.html` is the approved reference; `design/app-*.png` are screenshots of the real app (`node screenshots.mjs`).

## What stays in the browser

Favourites, notes, statuses, visit plans, the child's age, the saved starting point for directions and the town chosen for distances live in the visitor's browser (`minitandem-…` storage keys; keys of the earlier version are moved once by `storage-migration.js`). So do the Daycare applications and the commune chosen for them, under a key of their own that the family service never receives; they leave the browser only in a backup file. Family sync is switched off; these records are not sent to the server. A position from the browser's location service ("Use my location") stays in the page's memory and is never stored or sent as coordinates. Opening the map requests tiles from swisstopo for the displayed area.

## Licence

The code is under the MIT licence (`LICENSE`). It does not cover the catalogue data: facts, texts and contacts about activities and organisers, wherever they appear in this repository (mainly `data.js`, `data-practical.js`, `data-reviewed.js`, `data-geo.js`, `data-de.js`, `data-fr.js`, `data-childcare.js`, `research.md`, the JSON records under `editorial/` that hold them, and screenshots of the app). No licence is granted for them; they were compiled from the organisers' public pages.

Third-party files in `assets/` keep their own licences (Leaflet, Leaflet.markercluster, Lucide; the licence texts are next to them). The logo, the category icons and the weather icons are drawn for this project (MIT, `LICENSE`); the icons are in `category-icons.js`. The same file still holds the earlier set, Phosphor Icons 2.1.1 (MIT, `assets/PHOSPHOR-LICENSE`), and the switch back to its variants, which are compared in `design/icon-options-phosphor.html`. The photograph `assets/papiliorama-outside.jpg` is credited on the card that shows it (public domain, Wikimedia Commons).

Contact for corrections and removal requests: hello@minitandem.ch
