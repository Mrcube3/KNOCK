# KNOCK status

Updated: 2026-12-28 (afternoon, Lagos time). Session lead: AI agent (OpenCode / DeepSeek V4.1 Flash). Owner: @maris.

## Gate board

| Gate | State | Notes |
|---|---|---|
| 0. Truth check | **TESTED LOCALLY** | Reference tests re-run, tools verified, docs and agent files created |
| 1. Pocket | **TESTED LOCALLY** | 30 pocket tests incl. all attack tests, honest flows and 3,600-action random test |
| 2. List and factory | **TESTED LOCALLY** | 10 list tests, 8 factory tests; all three WASM files build with `stellar contract build` |
| 3. Testnet | **WORKS ON TESTNET** | Owner said yes to the first testnet deployment (rule 14). Everything deployed and redeployed with the same throwaway keys. Accepted, refused and flagged-later flows have real transaction links in `docs/EVIDENCE.md` and `deployments/testnet.json` |
| 4. Pages | **WORKS ON TESTNET** (buyer + owner flow, desktop Chromium) · copy/visual/mobile pass **TESTED LOCALLY** in Chromium at 390px, 360px and 320px · **owner phone/iPad test: not done (`WORKS ON A REAL DEVICE` not claimed)** | Playwright drives new deal → buyer pays → owner accepts → pockets → spend → return → proof on testnet. Pages use the violet/indigo palette requested by the owner (notarity.com screenshot), self-hosted Inter Variable (body) and Instrument Sans Variable (headlines) under the SIL Open Font License, calmer KNOCK copy, and phone-width layout checks with no horizontal overflow. The gate is not fully finished until the owner tests on their phone and iPad. The Freighter wallet buttons are `WRITTEN` and were not exercised with the real extension in this session |
| 5. Proof | **WORKS ON TESTNET** | Proof page re-hashes the deal text in the browser, compares with the fingerprint fixed in the pocket, shows the note, and asks Horizon testnet about a transaction (Playwright test passes) |
| 6. Judge page | **WORKS ON TESTNET** | Six-step "Try to break it" run passes end-to-end in Playwright (about 1.6 min): thief refused, clean accepted, later flag stops one pocket while another still pays, return the rest, push-around-the-door labelled sender unknown |
| 7. Release | README, `docs/SUBMISSION.md`, `docs/VIDEO.md` **WRITTEN**; clean clone **TESTED LOCALLY**; public repo pushed with owner's yes (`https://github.com/Mrcube3/KNOCK`, commit `38b988d`); site / video / submit **BLOCKED** | README, submission text, video script, MIT licence and local commits are written; a clean clone followed only the README and deployed + ran + passed logic checks (see `docs/EVIDENCE.md`). The owner said yes to publishing the repo; it is public at `https://github.com/Mrcube3/KNOCK` (verified pushed, working tree matches remote; `.env` not present). Putting a site online, uploading a video and submitting are **BLOCKED** by rule 14 until the owner says yes to each; the owner submits the form |

## What works

- **WORKS ON TESTNET** `contracts/knock_list`: three keepers, two must agree to flag/unflag/renew; warnings expire by themselves; any one keeper confirms freshness; `look` returns flagged, version, confirmed and warning details.
- **WORKS ON TESTNET** `contracts/knock_pocket`: one contract per deal. `knock`, `open(deal, even_if_flagged)`, `back(by)`, `pay(to, amount)`, `return_to_sender()`, `accept_unknown()`, `note()`, `status()`. States: Empty, Waiting, Accepted, Returned.
- **WORKS ON TESTNET** `contracts/knock_factory`: `create` deploys a real `knock_pocket` from one fixed WASM hash at a deterministic address derived from the factory and (owner, salt). `address_for` predicts it; `pockets(owner, page, page_size)` paginates; `pocket_count`.
- **WORKS ON TESTNET** `scripts/deploy.mjs`: rebuilds the three WASMs, creates/loads throwaway keys in `.env`, funds them from Friendbot, deploys list, factory and the test dollar Stellar Asset Contract, sets trustlines and test dollar balances, confirms the list, runs the accepted, refused and flagged-later flows for real, writes `deployments/testnet.json`.
- **WORKS ON TESTNET** local server `app/server/server.mjs` + pages built with Vite: New deal, Buyer page, At the door, Pockets, Spend, Proof, Try to break it. Every failed contract check is shown as "Refused by the contract (simulation only — nothing was sent)" with no transaction link.
- **TESTED LOCALLY** `npm run test:logic`: 14 checks. The browser's own SHA-256 and deal fingerprint match Node's `crypto` and the server copy in `scripts/lib/deal.mjs`, including the deals recorded in `deployments/testnet.json`.
- **TESTED LOCALLY** `npm run build`: TypeScript type check and Vite production build pass.
- **WRITTEN, screenshots TESTED LOCALLY (Chromium, not a real phone)** copy, visual language and mobile pass: every page's text rewritten in a shorter, concrete KNOCK voice; palette and controls refined to the violet/indigo notarity.com reference (white canvas, soft lavender light, indigo ink, pill buttons, rounded-square arch mark); self-hosted Inter Variable + Instrument Sans Variable fonts (OFL 1.1, files and licences in `app/public/fonts/`, no external requests); phone layout checked at 390px, 360px and 320px with no horizontal overflow. All honesty sentences kept. Details in `docs/EVIDENCE.md`.
- **WORKS ON TESTNET** `npm run test:e2e`: 6 Playwright tests, 6 passed (4.3 m), one worker, testnet transactions. This run was on the final font/copy pass (test 3 passed with the stale-warning fix, judge passed with the 75 s poll/resend change). Testnet RPC congestion fixes (75 s poll + same-hash resend, retry transient RPC errors, refresh expired test warning in `/api/test/flag`) are in `scripts/lib/chain.mjs` and `app/server/server.mjs`; no test was weakened or given retries. The only Playwright edits in the font/copy pass were synced label strings where the owner asked to remove "real testnet / throwaway" hype wording; same steps and assertions otherwise.

## What is simulated or not yet proven

- **SIMULATED (labelled on screen and in README):** the stolen-money list is a made-up test list with our own throwaway test accounts only. No real people, no real wallet addresses, no real money.
- **SIMULATED (labelled on screen and in README):** "test dollars" (asset code `KNOCKUSD`) are our own test token on testnet with a throwaway issuer. No real value. XLM is not supported.
- **Labelled convenience, not a stand-in for the contract:** the "throwaway test owner/buyer" buttons and the judge page are signed by the local server using throwaway testnet keys from the git-ignored `.env`. The pages say so on screen.
- **WRITTEN, not proven on testnet:** the "My Freighter wallet" path (create, pay, accept, spend, take back) calls the real `@stellar/freighter-api` 6.0.2 (`requestAccess`, `signTransaction`). No Playwright test could drive the real Freighter extension, so this path has not been exercised end-to-end.
- **Not tested on a real phone or iPad:** CSS is mobile-first and responsive, but no real device has been used yet. That is the owner's Gate 4 check.
- **Cannot do:** know money is stolen before someone reports it; stop a freeze; make a court or exchange accept the proof; stop two dishonest people writing a false deal; recover money accepted as "sender unknown" (there is no address); stop the coin's issuer from taking back (clawback) — the page only shows it.

## What is blocked

- Creating or publishing a git repository: done with the owner's clear yes — public repo `https://github.com/Mrcube3/KNOCK`, branch `main`, pushed 2026-12-28. Only tracked project files were pushed (`.env` is git-ignored and returns 404 on GitHub).
- Putting the site online: **BLOCKED** by rule 14 (needs the owner's clear yes). The app runs locally at `http://127.0.0.1:8787`.
- Uploading a video: **BLOCKED** by rule 14. `docs/VIDEO.md` is a script ready to record.
- Submitting to the hackathon: **BLOCKED** by rule 14. The owner said they will submit it themselves.

## Decisions worth knowing (see DECISIONS.md)

- `back(by)` takes the caller address so buyer or owner can call it; the money always goes only to the buyer.
- Unknown pushed money can be accepted with `accept_unknown()` only when the pocket has no buyer payment and no note yet (state Empty, or Returned without a note). Extra money pushed into a pocket that has a buyer payment stays labelled "sender unknown" and unspendable.
- `pay` also refuses when the list is old or broken, except for a pocket accepted as "sender unknown".
- `return_to_sender()` works while the buyer is flagged and with an old list, sends what is really left to the buyer, closes the pocket, and leaves the note unchanged.
- The browser never gets a secret key. All Stellar SDK work runs in the local server; the browser only asks Freighter to sign when the user picks the Freighter path.
- Deal text and its random secret travel only in the URL fragment after `#`; pages never send them to the server. The server only receives public addresses and hashes.
- Pockets are listed newest first (the server reads the factory's pages from the end; the factory itself appends new pockets).
- Playwright gets three test-harness endpoints (`/api/test/keeper-confirm`, `/api/test/flag`, `/api/test/unflag`) that only work on our own throwaway test accounts. They are not user features. `/api/test/flag` always refreshes an existing warning so it cannot expire in the middle of a test run.
- Visual language: white canvas with soft violet light, indigo ink, bold grotesk headlines, pill buttons and an indigo-to-violet arch mark, inspired by the notarity.com screenshot the owner shared (first pass took editorial cues from the Gandour case study at dd.nyc). No assets, fonts or code copied from either site. Typefaces are self-hosted open-source fonts: Inter Variable (body) and Instrument Sans Variable (headlines), SIL Open Font License 1.1, woff2 files and licence texts in `app/public/fonts/`; no external font requests.
- Honest copy without hype: the visible UI names Stellar testnet calmly in the top bar (`Stellar testnet`, `test dollars only · no real money`), says refused actions are simulation only, keeps the required honesty lines (`Green means “not on this list at this time”. It never means safe or clean.`, `This does not stop a freeze and is not legal advice.`), and no longer repeats "real testnet / no mock / throwaway" hype wording. Disposable accounts are called "test accounts" and signed by the local server (still recorded in README and these docs as throwaway testnet keys from `.env`).

## Next step

1. Owner: try the new violet/indigo look and copy, and test the local pages on your phone and iPad (`npm start`, open `http://127.0.0.1:8787`; from a phone on the same Wi-Fi run `HOST=0.0.0.0 npm start` and open `http://<computer-ip>:8787`). Tell me if anything still looks off.
2. Owner: test the Freighter wallet path in a browser with Freighter set to Testnet, if you want that path claimed.
3. Owner: say yes to putting a site online / recording and uploading the video / submitting, one action at a time (the repo is already public at `https://github.com/Mrcube3/KNOCK`).
4. Re-read the official hackathon rules page before submitting; this session could not verify that page's contents beyond what `BUILD_PROMPT.md` records.

## Helpers

`.claude/agents/` holds the four helper role files (contract-engineer, app-engineer, attacker, truth-checker). This session's harness had no subagent runner for them, so the lead did the four jobs itself in order (rule in section 3).
