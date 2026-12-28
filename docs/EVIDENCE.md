# KNOCK evidence

Format: claim — status — command or link — date.

All dates are 2026-12-27 (Lagos time) unless stated. Nothing here is mainnet. Every network link is **Stellar testnet** (`https://stellar.expert/explorer/testnet/...` and `https://horizon-testnet.stellar.org/...`).

## Tools (verified 2026-12-27)

| Tool | Real value from this session | Command |
|---|---|---|
| Rust | `rustc 1.101.0 (4fe83d837 2026-12-22)` | `rustc --version` |
| Cargo | `cargo 1.101.0 (6b5fa479f 2026-12-16)` | `cargo --version` |
| Rust target | `wasm32v1-none` installed | `rustup target list --installed` |
| Stellar CLI | `stellar 30.1.0 (91ab0ef30cfe5c01264433970f496d54fac70b7a)`, stellar-xdr 30.0.0 | `stellar --version` |
| `soroban-sdk` | `30.1.0` (latest on crates.io) | `cargo search soroban-sdk --limit 1`, `Cargo.lock` |
| Node.js | `v26.15.1` (downloaded from nodejs.org; Node 22.12+ required) | `node --version` |
| npm | `11.21.3` | `npm --version` |
| `@stellar/stellar-sdk` | `17.5.0` | `node -e "console.log(require('./node_modules/@stellar/stellar-sdk/package.json').version)"` |
| `typescript` | `7.1.2` | `npm view typescript version` |
| `vite` | `8.4.6` | `npm view vite version` |
| `@playwright/test` | `1.66.1` | `npx playwright --version` |
| `@stellar/freighter-api` | `6.0.2` | `node_modules/@stellar/freighter-api/package.json` |
| Chromium for Playwright | `chromium-1260` installed under `~/Library/Caches/ms-playwright` | `npx playwright install chromium` |
| Network | registry.npmjs.org 200, soroban-testnet.stellar.org 405 (reachable, GET on root not allowed), friendbot 400 (reachable, missing params), github.com 200 | `curl -sS -m 10 -o /dev/null -w "%{http_code}" <url>` |

Note: Homebrew could not install Node (`/usr/local/var/homebrew` permission denied). Node was installed from the official nodejs.org tarball into `~/.local/node-v26.15.1-darwin-x64` and symlinked into `~/.local/bin`. That folder is outside the project; nothing else there was changed.

## Reference code (Gate 0)

- Claim: `reference/knock_door` passes its experiment test — **TESTED LOCALLY (reference only, not audited, never on testnet)** — `cd reference/knock_door && cargo test -- --nocapture` — 2026-12-27.
  Output: `test test::attacks ... ok`, `test result: ok. 1 passed; 0 failed`. Printed lines include: known thief knocks with 500 → refused (Flagged); spending money still at the door → refused; Tunde pushes it back → done; deal swapped → refused; list 2 hours old → refused; clean 500 accepted, note written, time 1007200 list 1 warned false; sender takes it back after yes → refused; accepting twice → refused; flagged later → that pocket stops, note unchanged; other pocket still pays 300; stranger pushes 77 → lies there; somebody else tries to open or pay → refused.
- Claim: `reference/knock_full_slot` passes its experiment test — **TESTED LOCALLY (reference only)** — `cd reference/knock_full_slot && cargo test -- --nocapture` — 2026-12-27.
  Output: `test test::door ... ok`, `test result: ok. 1 passed; 0 failed`. Printed lines: slot full 500/500 stranger pushes 1 → REFUSED; makes room for 200 → went in; one more → REFUSED; spends 100 and forgets to shrink slot → went in; spends and shrinks → REFUSED; coin company takes back 50 → not possible for this slot; empty wallet no slot → REFUSED; newer contract wallet → went in: no door possible there.

## SDK / API evidence (files read before first use)

Contracts were built from these SDK sources:
- `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/soroban-sdk-30.1.0/src/deploy.rs` lines 244–260 (`with_current_contract`), 502 (`deployed_address`), 539 (`deploy_v2`, deprecated), 583 (`deploy_contract(ContractExecutable, args)`).
- `.../soroban-sdk-30.1.0/src/lib.rs` / `deploy.rs` line 221: `ContractExecutable::Wasm(BytesN<32>)` is the fixed-code-hash executable; `ExternalRef` is the shared changeable one (not used).
- `.../soroban-sdk-30.1.0/src/storage.rs` lines 414, 430, 529, 635 (`extend_ttl`), 720–750 (testutils `get_ttl`).
- `.../soroban-sdk-30.1.0/src/token.rs` lines 160/330 (`transfer`), 450–485 (`set_authorized`, `clawback`), client name `StellarAssetClient` (line 260).
- `.../soroban-sdk-30.1.0/src/crypto.rs` line 133 (`sha256`), `src/xdr.rs` lines 48–104 (`ToXdr` for `IntoVal` types).
- `.../soroban-sdk-30.1.0/src/env.rs` lines 1270 (`register_stellar_asset_contract_v2`), 1398–1470 (`set_auths`, `mock_auths`), 1544 (`mock_all_auths`), 1896 (`as_contract`).
- `.../soroban-sdk-30.1.0/build.rs`: wasm builds require `STELLAR_CLI_VERSION` 30+; hence builds go through `stellar contract build`.
- Build script output: `stellar contract build` shakes the contract spec before writing the wasm.

App and test tools were used from installed packages (versions above):
- `node_modules/@stellar/stellar-sdk` 17.5.0: `Contract`, `TransactionBuilder`, `rpc.Server` (`getHealth`, `getAccount`, `simulateTransaction`, `sendTransaction`, `getTransaction`, `getLedgerEntries`), `Operation.createStellarAssetContract` with `asset.toXdrObject()`, `scValToNative`, `Address.fromScAddress`, `TransactionBuilder.fromXDR`, `authorizeEntry`; `StrKey.isValidEd25519PublicKey` / `isValidContract`.
- `node_modules/@stellar/freighter-api/build/@stellar/freighter-api/src/index.d.ts`: `requestAccess()` returns `Promise<{ address, error? }>`; `signTransaction(transactionXdr, opts?: { networkPassphrase, address?, ... })` returns `Promise<{ signedTxXdr, signerAddress, error? }>`. The d.ts notes `signAuthEntry` is deprecated; it is not used.
- `node_modules/playwright/types/test.d.ts`: `TestConfigWebServer` (`command`, `cwd`, `url`, `reuseExistingServer`, `timeout`), `use.channel`.
- Toran (SDF) Stellar Asset Contract address helper: the test dollar SAC id is computed from `(asset code, issuer)` and deployed with `Operation.createStellarAssetContract`; the deploy script prints the id and `deployments/testnet.json` stores it (`CDQVBPBI…BS4AG`).

## Contract tests (Gates 1 and 2)

Command: `cd contracts && cargo fmt --all -- --check && cargo clippy --all-targets && cargo test --workspace` — 2026-12-27.

- **TESTED LOCALLY** `knock_list`: 10 passed, 0 failed. Tests: `starts_clean_and_fresh`, `two_of_three_keepers_flag_and_unflag`, `one_keeper_alone_cannot_flag_or_unflag`, `missing_authorization_is_refused`, `bad_inputs_are_refused`, `warning_expires_by_itself_and_can_be_renewed`, `any_one_keeper_confirms_freshness_but_strangers_cannot`, `keepers_have_no_way_to_move_money`, `constructor_rejects_duplicate_keepers`, `storage_lifetime_is_extended`.
- **TESTED LOCALLY** `knock_pocket`: 30 passed, 0 failed (about 72 s; the random test is the slow one).
  `attack_flagged_buyer_is_refused_unless_owner_accepts_anyway`, `attack_owner_cannot_spend_waiting_money`, `attack_strangers_cannot_open_pay_return_or_back`, `attack_sender_cannot_take_money_back_after_acceptance`, `attack_deal_changed_after_money_knocked`, `attack_wrong_price_and_wrong_coin`, `attack_second_buyer_and_second_payment_are_refused`, `attack_acceptance_repeated_for_a_newer_date_is_refused`, `attack_old_list_is_refused_even_when_accepting_anyway`, `attack_broken_or_strange_list_is_refused`, `attack_one_keeper_alone_cannot_change_the_list`, `attack_warning_expires_by_itself`, `attack_keepers_cannot_move_money_open_or_change_notes`, `attack_buyer_flagged_later_stops_only_that_pocket`, `attack_money_pushed_around_the_door_is_never_the_buyers_payment`, `attack_extra_money_added_is_shown_unknown_and_never_spent`, `attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance`, `attack_call_back_in_during_transfer_fails`, `attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays`, `attack_coin_issuer_takes_back_from_a_waiting_pocket`, `attack_coin_issuer_takes_back_from_an_accepted_pocket`, `honest_pay_accept_spend_part_spend_rest`, `honest_pay_then_refuse_returns_money_only_to_buyer`, `honest_buyer_changes_mind_before_acceptance`, `honest_deal_expires_after_last_day`, `amount_edges_are_refused`, `constructor_refuses_zero_price`, `storage_lifetime_is_extended_and_persistent`, `no_upgrade_or_admin_function_exists`, `random_actions_keep_the_books_balanced`.
  Random test: 60 rounds × 60 actions = 3,600 random actions by owner, three possible buyers, thief, three keepers, issuer and the clock. After every action it checks tracked balances (including burned clawbacks), `real == recorded + unknown - taken_back`, only allowed state changes, and that no accepted note ever changes.
- **TESTED LOCALLY** `knock_factory`: 8 passed, 0 failed. Tests deploy the real pocket wasm from `contracts/knock_factory/fixtures/knock_pocket.wasm`: `create_deploys_a_real_pocket_at_a_known_address`, `every_payment_gets_its_own_address`, `attack_factory_address_cannot_be_taken_first`, `owner_must_approve_creation`, `bad_inputs_are_refused_and_deploy_nothing`, `pockets_are_listed_with_pages`, `factory_has_no_upgrade_function`, `pocket_from_factory_refuses_second_payment_and_keeps_its_rules`.
- Re-run at the end of the build session (after all app work, contracts untouched): see "Final re-checks" below.

## WASM builds

Command: `./scripts/build-contracts.sh` (runs `stellar contract build` and refreshes the pocket fixture) — 2026-12-27.

| Contract | Size | SHA-256 of wasm file |
|---|---|---|
| `knock_pocket` | 15,261 bytes | `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da` |
| `knock_list` | 4,931 bytes | `9358947ec160e50c95cf0ec92d09685029184ddd71980ba40e92cad3138420c9` |
| `knock_factory` | 4,138 bytes | `7b4c53d0b7baf632226c51e7da154a5831acbe594b17cc9c296ee3026a461830` |

## Testnet (Gate 3) — WORKS ON TESTNET

The owner said yes to the first testnet deployment. Redeploys used the same throwaway keys (rule 14). Everything below is from the latest deploy, recorded in `deployments/testnet.json` (`generatedAt: 2026-12-27T18:01:25.391Z`).

### Contracts (Stellar testnet)

| Thing | Contract ID | Explorer |
|---|---|---|
| Test list `knock_list` | `CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K` | https://stellar.expert/explorer/testnet/contract/CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K |
| Factory `knock_factory` | `CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO` | https://stellar.expert/explorer/testnet/contract/CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO |
| Test dollar SAC (`KNOCKUSD`, 7 decimals, issuer `GB35GFURRLUV7SCSBB2KES2ZUAOXT3KVYQ47CJ22UV3TARRBVOOFAZMT`) | `CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG` | https://stellar.expert/explorer/testnet/contract/CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG |

WASM hashes uploaded on-chain match the local builds: pocket `cd882e56…767da`, list `9358947e…420c9`, factory `7b4c53d0…61830`.

Deploy transactions (Horizon testnet returned `successful: true` for each):
- Upload pocket wasm: `88d38d6037a0c5e897246cb6e48cc211d9d0347f14aed0871b5462b6a63d2d77`
- Upload list wasm: `2caebe4d9c7e1e096983b258003a848f4aa51735a7dbd8284fdb248b5a66139a`
- Upload factory wasm: `7ffaf36d43653a7d6110caaefbb7b2b27af7c4aa3c8135e543f4931e53fc4e1d`
- Deploy list: `cfc1bab2a1920f7960e96fc9ecf0d9691bc1a63fdff41bbfac030cc928d2d05e`
- Deploy factory: `8067efda07f6c89f46d19591dadb87297b40f4f2a95e92689b742b7c095ee770`

### Accepted flow (deal 1: "one used bicycle", price 25 test dollars) — WORKS ON TESTNET

Pocket `CC5LY4T3YKEJN4JS6KVAO5M36U6YU3I7MJOZXAMDUFMGN7YOV2S2PP6K` (deal fingerprint `a4c9162d1da78d456f155396a3e487e7e77bd3d708d0e293a9dddf835ca35b8c`).

| Step | Transaction |
|---|---|
| Create pocket | https://stellar.expert/explorer/testnet/tx/bc17f6156d30e60c0c92f3137abeb0a57a6f9356ced353f340831091fbd8aa01 |
| Buyer 1 knocks (pays 25) | https://stellar.expert/explorer/testnet/tx/49ae4e1d506a27512ae40fed8588cb0120981b620fd8515f3c60eac210a06875 |
| Owner accepts (writes dated note) | https://stellar.expert/explorer/testnet/tx/147ad57f4dd86afc6dafb61b3321c4a8a1aeeeda12148aca387e2588fbc614b7 |
| Owner spends 10 to test merchant | https://stellar.expert/explorer/testnet/tx/4dca3a3c6674e31eaba50eacea9a1d893c7d1dfb1e00a8813b7893a8e05ae499 |

After this flow the deploy script read back: state Accepted, 15 test dollars left recorded for the buyer, 10 spent, merchant received 20 test dollars in total across the two pays of the deploy run.

### Refused flow (deal 3: flagged thief) — WORKS ON TESTNET, plain accept refused by simulation

Pocket `CAJFOICFYILRFL237QEH4BLM7JU4DE7HXDWCVYY23372RYBEXPPZB6GK` (fingerprint `df4bdbf02ca34192e693dff2ab37cf19562d27be051a439ee229e2d9346a613b`).

| Step | Transaction / result |
|---|---|
| Two keepers flag the test thief | https://stellar.expert/explorer/testnet/tx/09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e |
| Create pocket | https://stellar.expert/explorer/testnet/tx/897d1c3a96f21a5b7fb489b2cc592bd8e3e9b74436c438b0f7f3b5c343e7efe3 |
| Flagged thief knocks (25; money waits at the door) | https://stellar.expert/explorer/testnet/tx/6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b |
| Owner tries a plain accept | **Refused by simulation only: `Flagged (pocket contract error 4)` — no transaction was sent, no hash exists** |
| Owner refuses (`back`); 25 returns to the thief, no note | https://stellar.expert/explorer/testnet/tx/e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94 |

Read back after the flow: state Returned, real balance 0, recorded left 0, note `null`.

### Flagged-later flow — WORKS ON TESTNET

Buyer 1 is flagged after pocket 1 was accepted:
- Two keepers flag buyer 1: https://stellar.expert/explorer/testnet/tx/f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433
- Owner tries to spend 1 from pocket 1: **Refused by simulation only: `Flagged (pocket contract error 4)` — no transaction, no hash**. The note of pocket 1 was compared before and after flagging and was identical (the deploy script throws if it differs; `deployments/testnet.json` stores no changed-note flag — see the script's `expect` checks in `scripts/deploy.mjs`).
- Owner returns the remaining 15 of pocket 1 to buyer 1 (works while flagged; note unchanged): https://stellar.expert/explorer/testnet/tx/beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60

Pocket 2 (deal 2: "two hours of tutoring", separate buyer 2) kept working at the same time:
- Pocket `CCG2UHP33EOWLYLAH7ZADOUZ4IYI5I4ULHULW6GRAJQTSDQQ5OKRQ7MA` (fingerprint `452bcb28ec68a5e6ef28f36c0aeef111d00fe632c0021077c11154644763cea0`)
- Create: https://stellar.expert/explorer/testnet/tx/65be33e2747f4ecc778592b2ee2db6d104b0cd9af601cf23face8d84f2bb1d29
- Buyer 2 knocks: https://stellar.expert/explorer/testnet/tx/c4d470f4b9744ce39b4365a8775cd1b63d6d8dabf24599a620ab063f54dbc725
- Owner accepts: https://stellar.expert/explorer/testnet/tx/c9be58aa7976916def942cb2fa729bfd7198ef669636ca1930f14dc5752b6298
- Owner spends 10 to test merchant: https://stellar.expert/explorer/testnet/tx/8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa

### Link check

Command (Python, Horizon testnet `GET /transactions/<hash>` for every 64-hex transaction hash in `deployments/testnet.json`) — 2026-12-27. Result: all 19 transaction hashes in `deployments/testnet.json` were found on Horizon testnet with `successful: true` (ledgers 6474139–6474165). Values that are WASM hashes, deal fingerprints or deal secrets are not transactions and correctly return 404 on Horizon.

### What one pocket costs on testnet (real numbers from Horizon)

`fee_charged` in stroops (1 XLM = 10,000,000 stroops) from Horizon testnet for the recorded transactions:

| Action | `fee_charged` (stroops) | XLM |
|---|---|---|
| Deploy list contract | 519,502 | 0.0519502 |
| Deploy factory contract | 319,915 | 0.0319915 |
| **Create one pocket** (includes new contract + storage) | 1,409,658 | 0.1409658 |
| Buyer knocks | 161,221 | 0.0161221 |
| Owner accepts | 492,159 | 0.0492159 |
| Owner spends | 9,183 | 0.0009183 |
| Owner refuses (`back`) | 8,334 | 0.0008334 |

Test XLM came from Friendbot and has no real value. Storage rent is part of the `create` fee and of the contract's storage writes; TTL is extended on every write (about 30 days threshold, 90 days target).

## App and browser tests (Gates 4–6)

### Build and logic checks — TESTED LOCALLY

Command: `npm run build` — 2026-12-27. Output:
```
> tsc --noEmit -p app && vite build app
vite v8.4.6 building client environment for production...
✓ 21 modules transformed.
app/dist/index.html                   0.72 kB │ gzip:  0.42 kB
app/dist/assets/index-B1USA7cG.css   22.49 kB │ gzip:  5.65 kB
app/dist/assets/index-DDeOk0Nl.js   113.12 kB │ gzip: 32.59 kB
✓ built in 95ms
```

Command: `npm run build` after the font/copy pass — 2026-12-28. Output:
```
✓ 21 modules transformed.
rendering chunks...
computing gzip size...
app/dist/index.html                   0.95 kB │ gzip:  0.48 kB
app/dist/assets/index-D-L5y-Dq.css   22.79 kB │ gzip:  5.70 kB
app/dist/assets/index-BQTqQCOd.js   111.89 kB │ gzip: 32.32 kB

✓ built in 175ms
```

Command: `npm run test:logic` — 2026-12-27. Output: `ok 1` … `ok 14`, `14 checks passed.` It checks the browser SHA-256 (`app/src/sha256.ts`) against `node:crypto` (block boundaries, unicode, 200 random inputs), the browser fingerprint and link encoding (`app/src/deal.ts`) against the server copy (`scripts/lib/deal.mjs`), tamper detection, damaged-fragment rejection, and re-hashes the deals recorded in `deployments/testnet.json` to the fingerprints fixed on testnet.

### Copy, visual language and mobile pass — WRITTEN, screenshots TESTED LOCALLY (Chromium)

Dates: 2026-12-27 late night and 2026-12-28 (Lagos time). The owner asked for sharper copy and a layout that works on phones, pointed at the Nouvelle Parfumerie Gandour website case study (`https://dd.nyc/work/nouvelle-parfumerie-gandour-website-trade-show-design/`) as a first design-language reference, then shared a screenshot of `notarity.com` and asked for that colour match.

- **Copy:** every page's lead, hints, cards and errors were rewritten in a shorter, concrete KNOCK voice (door, pocket, dated note, test list). All required honesty sentences were kept (for example `Green means “not on this list at this time”. It never means safe or clean.`, `This does not stop a freeze and is not legal advice.`). README and `docs/VIDEO.md` button names were updated to match the current on-screen labels. A later owner-requested pass (2026-12-28) removed the loud "real testnet / no mock / throwaway" wording from the visible UI; see below.
- **Visual language (inspired, nothing copied):** final palette follows the notarity.com screenshot: clean white canvas with soft violet/lavender light (`#efeaff`, `#f4f2ff`), deep indigo ink (`#17143a`), bold grotesk headlines (self-hosted Inter Variable + Instrument Sans Variable; see the font pass below), rounded cards (`16–18px`), pill-shaped buttons, a vivid indigo-to-violet primary action (`#5b4bf0 → #7c5cff`), an outlined white secondary pill, a centred lavender-gradient hero with subtle arch line art, a deep indigo statement band, and a rounded-square gradient arch/door mark in the top bar. An earlier pass used a warm-paper/cobalt/clay editorial palette; the owner preferred this violet/indigo direction. No images, fonts, text, assets or code were taken from either site; README says so in a design note.
- **Mobile pass (`app/src/styles.css`):** 4-column single-line nav grid, touch targets at least 44px for buttons (48px inputs/primary), 16px form controls on phones to stop iOS zoom, single-column key/value lists, full-width main actions, collapsed secondary info in native `<details>`, safe-area padding and tighter spacing. The top bar is static on phones (so the brand + 4 tabs do not eat the viewport) and sticky on desktop. No markup semantics or form labels needed for tests were removed.
- **Screenshot check (built app + local server, Chromium 1260, final palette):** full-page screenshots at `390x844` (home, judge, buyer, door, proof, pockets, spend) and `1280x900` (same pages) with `document.documentElement.scrollWidth == clientWidth` on every page (390 == 390; 1280 == 1280); top-of-page shots at `360x780` for home, judge and buyer also measured 360 == 360 (no horizontal overflow). Page heights at 390: home 2204, judge 2442, buyer 3676, door 3566, proof 5151, pockets 1266, spend 844. Final screenshots: `/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-violet/`. This is Chromium device emulation, not a real phone: `WORKS ON A REAL DEVICE` is still not claimed.

### Testnet resilience fixes (after observed congestion) — WRITTEN, re-tested below

During the copy/UI pass two real testnet failures were observed in `/tmp/knock-e2e-ui-simplify-2.log` and `/tmp/knock-server.log`:
1. Test 3 failed at `buyer-owner.spec.ts:134` because the thief showed "not on this list at this time". Root cause: `/api/test/flag` returned `already: true` for an existing warning without renewing it, and the earlier warning ended before test 3 ran. Fix in `app/server/server.mjs`: `/api/test/flag` now unflags an active warning and writes a fresh one with a full hour left.
2. The judge run logged `POST /api/judge/start -> 500 (76297 ms)` with `transaction ... not confirmed after 45000 ms`. Fix in `scripts/lib/chain.mjs` and `app/server/server.mjs`: transient RPC errors (queue full, timeouts, 429/502/503/504 and safe pre-inclusion rejections) are retried with backoff; `pollTx` now waits 75 s and re-broadcasts the exact same signed transaction (same hash) when RPC reports `NOT_FOUND`; real contract simulation refusals are returned unchanged, never retried and never mocked. No test was skipped, weakened or given retries.

### Playwright end-to-end — WORKS ON TESTNET

Command: `npm run test:e2e` (server on `http://127.0.0.1:8787`, Chromium 1260, one worker, real Stellar testnet) — 2026-12-27. Output:
```
Running 6 tests using 1 worker
  ✓  1 app/tests/buyer-owner.spec.ts:11:3 › Buyer and owner finish a deal using only the pages (Stellar testnet) › new deal → buyer 1 pays → owner accepts → pockets → spend 10 → return the rest → proof (1.0m)
  ✓  2 app/tests/buyer-owner.spec.ts:107:3 › … › owner refuses a waiting payment: the money goes back to buyer 2 and no note is written (31.5s)
  ✓  3 app/tests/buyer-owner.spec.ts:128:3 › … › flagged buyer: plain Accept is refused (simulation only); Accept anyway needs a second step and writes a warned note (32.2s)
  ✓  4 app/tests/buyer-owner.spec.ts:175:3 › … › a tampered deal link is refused on the buyer page and fails the proof check (14.4s)
  ✓  5 app/tests/buyer-owner.spec.ts:210:3 › … › new deal form refuses a zero price without sending anything (986ms)
  ✓  6 app/tests/judge.spec.ts:7:3 › Judge page — try to break it, in order › the six steps run on testnet and show honest refusals and notes (1.6m)

  6 passed (4.2m)
```

This final rerun (2026-12-28 afternoon, log `/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-e2e-violet.log`) ran on the final violet/indigo CSS. Test 3 passed with the `/api/test/flag` warning-refresh fix, and the judge run passed with the 75 s poll/resend change; no retries, no skipped or weakened tests.

After the font/copy pass, the full suite was rerun (2026-12-28, log `/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-e2e-fonts.log`):
```
Running 6 tests using 1 worker
  ✓  1 app/tests/buyer-owner.spec.ts:11:3 › … new deal → buyer 1 pays → owner accepts → pockets → spend 10 → return the rest → proof (1.0m)
  ✓  2 app/tests/buyer-owner.spec.ts:107:3 › … owner refuses a waiting payment: the money goes back to buyer 2 and no note is written (31.8s)
  ✓  3 app/tests/buyer-owner.spec.ts:128:3 › … flagged buyer: plain Accept is refused (simulation only); Accept anyway needs a second step and writes a warned note (33.2s)
  ✓  4 app/tests/buyer-owner.spec.ts:175:3 › … a tampered deal link is refused on the buyer page and fails the proof check (14.0s)
  ✓  5 app/tests/buyer-owner.spec.ts:210:3 › … new deal form refuses a zero price without sending anything (923ms)
  ✓  6 app/tests/judge.spec.ts:7:3 › Judge page — try to break it, in order › the six steps run on testnet and show honest refusals and notes (1.6m)

  6 passed (4.3m)
```
No retries, one worker. The only test-file edits in this pass were synced copy strings in `app/tests/helpers.ts`, `app/tests/buyer-owner.spec.ts` and `app/tests/judge.spec.ts` (for example `Done on testnet` → `Done`, `Horizon testnet found this transaction and it succeeded` → `Transaction found and it succeeded`, judge page labels); no step or assertion coverage was removed.

What those tests really did on testnet (throwaway test accounts signed by the local server; the test list is made-up):
1. New deal page → pocket created; buyer page shows the deal and the fingerprint check; buyer 1 pays; money waits at the door; owner page shows "not on this list at this time"; owner accepts; note shows from buyer 1, 25.00 test dollars, warning shown: no, accepted anyway: no; Pockets page lists the payment; Spend page pays 10 of 25 to the test merchant and shows 15.00 left; an attempt to spend 99 is refused by the form before any network call; owner returns the remaining 15 via the second-step confirm, pocket becomes returned and the note is unchanged; proof page shows deal matches, note, and Horizon testnet finds the transaction and says it succeeded; pasting the accept tx hash into the proof page check also succeeds.
2. Owner refuses a waiting payment from buyer 2 → money returned to buyer 2, no note written; buyer page shows the pocket closed.
3. Flagged buyer (thief) pays → plain Accept is refused by simulation (`Flagged (pocket contract error 4)`, no green result, no tx link, no note, still waiting); "Accept anyway" needs a second step, Cancel writes nothing; confirming writes a note with "Warning shown at accept: yes — buyer was on the test list" and "Owner accepted anyway: yes — accepted while flagged".
4. A tampered deal link (deal text edited, same pocket) → buyer page shows "The deal text in this link does NOT match this pocket", all pay buttons are disabled; proof page shows "Deal text does NOT match this pocket contract" and NO MATCH badges; the original link still matches.
5. Zero price in the new deal form → refused by the form; nothing sent.
6. Judge page full run (about 1.6 min): start creates pockets A/B/C, confirms the list, flags the thief; step 1 thief pays C (flagged, waiting); step 2 plain accept refused by simulation with `Flagged (pocket contract error 4)` and no tx link, owner refuses C back to thief; step 3 buyer 1 pays A and owner accepts (note from buyer 1, warned: no); step 4 keepers flag buyer 1, spend from A refused by simulation with `Flagged` and no tx link, A's note unchanged, buyer 2 pays B / accepted / 10 spent from B (15 left); step 5 owner returns the rest of A to flagged buyer 1, note unchanged; step 6 test thief transfers 30 straight to C, shown as sender unknown, owner accepts with a "sender unknown" note (no buyer, no deal fingerprint, no list check); page reload restores the run from session storage.

### Font and copy pass — 2026-12-28 (owner request)

The owner asked for a more professional font and for the repeated "real testnet / no mock / throwaway" wording to be removed because it looked scammy.

- **Fonts (self-hosted, no third-party requests):** body/UI uses **Inter Variable** (`inter-latin-wght-normal.woff2`, 49,084 bytes, weight 100–900) from the npm package `@fontsource-variable/inter` 6.0.1; headlines use **Instrument Sans Variable** (`instrument-sans-latin-wght-normal.woff2`, 29,248 bytes, weight 400–700) from `@fontsource-variable/instrument-sans` 6.0.0. Both are SIL Open Font License 1.1; licence texts and woff2 files are placed in `app/public/fonts/` (committed in this pass) (`LICENSE-inter.txt`, `LICENSE-instrument-sans.txt`). SHA-256: Inter `547e20084dd8c790810ed9d511253308763e1843eaf701fcb2119e6f317074fc`; Instrument Sans `b9cbb9d1f8cd2a9e55ce9e6972a0841102f9a748b9954410583501402cb3758c`. `app/src/styles.css` declares `@font-face` with `/fonts/...woff2`; `app/index.html` preloads both; `app/server/server.mjs` serves `.woff2` as `font/woff2`. `curl -sI http://127.0.0.1:8787/fonts/inter-latin-wght-normal.woff2` returned `HTTP/1.1 200 OK`, `content-type: font/woff2`. In Chromium, `document.fonts.check` was true for both families, computed `h1` font-family was `"Instrument Sans Variable"` (weight 700), body `"Inter Variable"`, and no external font host is referenced anywhere in the app.
- **Copy cleanup:** removed hype wording from the visible UI ("real Stellar testnet", "No stand-in, no mock: every step is real testnet", "throwaway" labels, "Horizon testnet found…", "…on testnet" busy texts, "Done on testnet"). Kept the calm `Stellar testnet` badge, `test dollars only · no real money`, Freighter's "Set Freighter to Testnet" instruction, all test-dollar labels, simulation-only refusal wording, sender-unknown wording, and the required honesty lines (`Green means “not on this list at this time”. It never means safe or clean.`, `This does not stop a freeze and is not legal advice.`). The top-level testnet disclosure (network badge + test dollars note) stays visible on every page.
- **Visual/mobile re-check (Chromium):** built app + local server, screenshots at 390x844, 360x780, 320x675 and 1280x900 for home, judge, buyer, door, proof, pockets, spend; `scrollWidth == clientWidth` on all 28 page/width checks (390/360/320/1280). Screenshots: `/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-fonts/`.
- **Tests:** `npm run test:logic` still `14 checks passed.`; `npm run test:e2e` still 6 passed (4.3m, log above), no retries. Playwright edits were only synced label strings (same assertions and behaviour); README and `docs/VIDEO.md` labels updated.

### Front page pass — 2026-12-28 (owner request)

The owner asked whether New deal should be the front page. Route `#/` already renders New deal, but the old full-height hero spent the first screen on a marketing panel whose primary button went to the judge page, so the form sat below the fold (especially on phones). Change: the hero is now a compact left-aligned intro banner (headline, one-line lead, subtle arch art, no buttons), and the New deal form follows immediately as the first interactive thing on the page; the judge page stays one tap away in the top bar and on `#/judge`. Files: `app/src/pages/newDeal.ts`, `app/src/styles.css`. `npm run build` after this change:
```
app/dist/index.html                   0.95 kB │ gzip:  0.48 kB
app/dist/assets/index-MCB2SAHg.css   22.13 kB │ gzip:  5.59 kB
app/dist/assets/index-BnlefOYF.js   111.58 kB │ gzip: 32.20 kB
✓ built in 162ms
```
Chromium check on home at `390x844`, `360x780`, `320x675`, `1280x900`: `scrollWidth == clientWidth` on all four, form field `top` at 580 / 575 / 665 / 560 px (visible in the first viewport on every width); screenshots `m-home-front.png`, `s-home-front.png`, `xs-home-front.png`, `d-home-front.png` in `/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-fonts/`.

First e2e rerun after the change (`/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-e2e-home.log`): test 1 failed at the door check because buyer 1 was flagged with reason code 2 mid-test. The server log showed judge-page steps from another run interleaved with test 1's own calls (a leftover judge run signing with the same test accounts at the same time), not a product failure. With no other run active, the clean rerun (`/private/var/folders/51/5bv3ygjd7g95lhdsqf4ldhqr0000gn/T/opencode/knock-e2e-home2.log`, 2026-12-28) passed:
```
Running 6 tests using 1 worker
  ✓  1 app/tests/buyer-owner.spec.ts:11:3 › … new deal → buyer 1 pays → owner accepts → pockets → spend 10 → return the rest → proof (56.9s)
  ✓  2 app/tests/buyer-owner.spec.ts:107:3 › … owner refuses a waiting payment: the money goes back to buyer 2 and no note is written (31.3s)
  ✓  3 app/tests/buyer-owner.spec.ts:128:3 › … flagged buyer: plain Accept is refused (simulation only); Accept anyway needs a second step and writes a warned note (33.7s)
  ✓  4 app/tests/buyer-owner.spec.ts:175:3 › … a tampered deal link is refused on the buyer page and fails the proof check (14.0s)
  ✓  5 app/tests/buyer-owner.spec.ts:210:3 › … new deal form refuses a zero price without sending anything (907ms)
  ✓  6 app/tests/judge.spec.ts:7:3 › Judge page — try to break it, in order › the six steps run on testnet and show honest refusals and notes (1.7m)

  6 passed (4.4m)
```
No retries, one worker.

### Stand-ins and limits (stated on screen and in README)

- **SIMULATED (labelled):** the test list is made up with our own throwaway test accounts. No real stolen-money data, no real people's addresses.
- **SIMULATED (labelled):** `KNOCKUSD` "test dollars" are our own testnet token issued by a throwaway issuer. No real value. XLM is not supported by KNOCK.
- **Labelled convenience:** "Throwaway test owner/buyer" buttons and the judge page are signed by the local server using throwaway testnet keys from `.env`. The screen says so on every such card.
- **WRITTEN, not exercised end-to-end:** the Freighter wallet path (`app/src/wallet.ts`, `app/src/walletState.ts`) calls the real `@stellar/freighter-api` 6.0.2. Playwright Chromium has no Freighter extension, so no automated test drove it. It needs a manual test with Freighter set to Testnet.
- **Not tested on a real phone or iPad.** The owner has not confirmed a real device; `WORKS ON A REAL DEVICE` is not claimed.

## Attack review (app, this session)

Attack review checks and results:
- **XSS / hostile deal text:** all DOM is built with `document.createElement` / text nodes (`app/src/ui.ts` `h()`), never `innerHTML`; the only link built from data is checked by `safeHref` (only `#/` paths and `https://stellar.expert/explorer/testnet/...`). Deal text in links is shown with `textContent`. `grep -rn "innerHTML\|outerHTML\|insertAdjacentHTML\|eval(" app/src` returns nothing.
- **Secret leakage:** no secret is in the browser bundle (the bundle never imports `.env`; the only env access is server-side in `app/server/server.mjs`). Deal data stays in the URL fragment after `#`; pages use hash routes; the server log prints paths without fragments. `grep -rn "SECRET" app/src` returns nothing.
- **Tampered deal link:** hash mismatch turns paying off on the buyer page and fails the proof check (Playwright test 4 above).
- **Spoofed/mismatched pocket:** contract fixes owner, coin, price, deal fingerprint, last day and list in its constructor; pages read everything from the chain and only show the link's deal text when the re-hashed fingerprint matches.
- **Refusal honesty:** contract refusals come from real simulation failures and render as "Refused by the contract (simulation only — nothing was sent)" with no tx link; no fake hashes are generated anywhere (`grep -rn "fake\|mock\|stub" app/src app/server scripts` has no hits).
- **Server input checks:** addresses checked with `StrKey` helpers, amounts as integer base-unit strings parsed with `BigInt`, last day must be in the future, deal fingerprint and salt must be 32-byte hex, coin must be our test dollar, unknown actions rejected.
- **Server-signed test helpers:** the one-press buttons and judge page sign only with the labelled throwaway test keys from `.env`. The contracts still enforce every rule, so a test key that is not the pocket's owner (or buyer) is refused by simulation. The server listens on `127.0.0.1` by default and is a local testnet demo signer, not a custody service; anyone who can reach it can drive those throwaway test accounts. It must not be treated as a wallet for real money (it has none and never touches mainnet).
- **Not done:** no third-party audit; not claimed secure or audited.

## Final re-checks

All on 2026-12-27 (Lagos time), after the app, deploy script and docs were complete.

### Contracts re-check — TESTED LOCALLY

Command: `cd contracts && cargo fmt --all -- --check && cargo clippy --all-targets && cargo test --workspace`.

Output (log `/tmp/knock-contracts-check.log`, exit 0): `cargo fmt` and `cargo clippy` clean; `knock_factory`: `test result: ok. 8 passed; 0 failed; ... finished in 0.47s`; `knock_list`: `ok. 10 passed; 0 failed; ... 0.11s`; `knock_pocket`: `ok. 30 passed; 0 failed; ... 75.76s`; helper/doc test binaries 0 passed; `exit 0`.

### Clean-clone proof — TESTED LOCALLY

- Cloned `/Users/cube/Documents/hackatones /KNOCK` (commit `e8cb012`) into a fresh empty folder in the approved temp directory: `git clone ...` succeeded.
- To respect rule 14 (redeploy to testnet with the same throwaway keys), copied our git-ignored `.env` (throwaway testnet keys, never printed) into the clone's `.env` with mode 600; the clone's `git status` stayed clean before running.
- Ran the README command pieces from the clone: `npm install && npm run deploy` (log `/tmp/knock-clean-clone.log`, exit 0). Output highlights:
  - `stellar contract build` printed the same WASM SHA-256 hashes as the recorded deployment (pocket `cd882e56…767da`, list `9358947e…420c9`, factory `7b4c53d0…61830`; sizes 15,261 / 4,931 / 4,138 bytes).
  - `TESTNET DEPLOY COMPLETE (real testnet transactions):` new list `CBM5RR6YKZNEFSWVKMLSMBS3GQJEHWJUSGJ3MUBTPC4C535F7IL5SPXZ`, new factory `CDW4GTDGUNHELL6LTEX2L354D2A4AIL425J77W6EGRIPTXVY2LN6SWXM`, same test dollar `CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG`. (These IDs exist in the temp clone's `deployments/testnet.json` only; the repo's recorded deployment is unchanged.)
  - Flows: accepted (buyer 1 pays 25, owner accepts, spends 10); refused (`plain accept refused: Flagged (pocket contract error 4); owner refused, 25 test dollars returned to the thief; no note written`); flagged later (`refused: Flagged (pocket contract error 4); note unchanged, left still 15`); return rest (`returned 15 test dollars to buyer1; note unchanged, pocket closed (state Returned)`).
- Started `npm start` in the clone (log `/tmp/knock-clean-clone-server.log`): Vite built the pages; server printed `KNOCK server on http://127.0.0.1:8787`, `Network: Stellar TESTNET only`, and the clone's factory/list/test-dollar IDs.
- Health and page check: `curl -s http://127.0.0.1:8787/api/health` returned `{"ok":true,"rpc":"healthy","latestLedger":6474771,"now":1798397517}`; `GET /` returned the KNOCK HTML page (`<title>KNOCK — a wallet with a door</title>`); `GET /api/config` returned `network: testnet` plus contracts/test accounts.
- `npm run test:logic` in the clone: `ok 1` … `ok 14`, `14 checks passed.` (including re-hashing the clone's newly recorded deals).

### Truth-check, links and secrets — this session

- **README claims check:** every contract ID, transaction hash, fee number and test count in `README.md` comes from `deployments/testnet.json`, Horizon testnet, or the commands recorded above. Forbidden-claim grep over `README.md`, `docs/*`, `app/src`, `app/server` found only negations ("not audited", "not production-ready") and the required honest wording; no "secure", "unhackable", "production-ready" or similar claim.
- **Transaction links:** Python check over every `stellar.expert/explorer/testnet/tx/<hash>` link in `README.md` (19 unique hashes) — Horizon testnet `GET /transactions/<hash>` returned `successful: true` for all 19. (In an earlier pass, all 19 transaction hashes in `deployments/testnet.json` were checked the same way; values that are WASM hashes, fingerprints or secrets are not transactions.)
- **Final re-check after UI/resilience edits (2026-12-28):** Node secret scan over 116 project files (excluding `.env`, `node_modules`, `target`, `dist`, `test-results`, `reference`) plus the full `git log --all -p`: `{"secretValues":10,"filesChecked":116,"fileHits":[],"historySecretHits":0,"seedPatternMatchesInHistory":0}` (values never printed). Forbidden-claim grep over `README.md`, `docs`, `app/src`, `app/server` returned no affirmative hits. `npm run build` passed (output above); `npm run test:e2e` passed 6/6 (output above).
- **Secrets:** Node script compared the 10 throwaway secret values in `.env` (never printed) against all 126 tracked files and the full `git log --all -p` history, and searched for the Stellar secret-seed pattern `S[A-Z2-7]{55}`: `secret values checked: 10`, `tracked files checked: 126`, `seed-pattern matches in history: 0`, `hits: []`, `forbidden tracked paths: []` (`.env`, `app/dist/`, `node_modules/`, `test-results/` are not tracked). `deployments/testnet.json` contains only public keys, contract IDs, tx hashes and test-deal links.
- **Honesty wording on screen:** proof page shows "This does not stop a freeze and is not legal advice."; buyer/door/new-deal pages say green means "not on this list at this time" and never safe or clean; judge page and test-account cards say accounts are disposable test accounts signed by the local server and test dollars have no real value; the top bar always shows `Stellar testnet` and `test dollars only · no real money`.
- **Final re-check after font/copy pass (2026-12-28):** Node secret scan over 121 project files (excluding `.env`, `node_modules`, `target`, `dist`, `test-results`, `reference`) plus the full `git log --all -p`: `{"secretValues":10,"filesChecked":121,"fileHits":[],"historySecretHits":0,"seedPatternMatchesInHistory":0}` (values never printed). Forbidden-claim grep over `README.md`, `docs`, `app/src`, `app/server`, `scripts` returned no affirmative hits. `npm run build` passed (output above); `npm run test:e2e` passed 6/6 (4.3m, output above); no `innerHTML` in `app/src`.
- **Repo published (2026-12-28):** after the owner's clear yes, pushed `main` to the empty public repo `https://github.com/Mrcube3/KNOCK` with `git push -u origin main` (`* [new branch] main -> main`; `git ls-remote origin` showed `38b988d890767ef9f94f15cc87f9e34edd998baa refs/heads/main`, matching local). `gh repo view` reported `visibility: PUBLIC`, default branch `main`. `GET /repos/Mrcube3/KNOCK/contents/.env` returned HTTP 404 (the git-ignored `.env` was not pushed). Authentication used GitHub CLI device login (`gh auth login --web`), installed as a downloaded GitHub CLI v2.108.0 binary in `~/.local/bin/gh`; no secret or token was printed or committed.
- **Not verified in this session:** Stellar Expert's contract API returned HTTP 403 to a scripted request (bot protection), so contract explorer pages were not re-fetched by script; contract existence was verified through the deploy script's RPC reads, flows and Horizon transactions. The official DoraHacks rules page was not re-fetched; the owner should re-read it before submitting.
- **Not claimed:** `WORKS ON A REAL DEVICE` (owner phone/iPad pending), Freighter path end-to-end (`WRITTEN`), any audit or security guarantee.
