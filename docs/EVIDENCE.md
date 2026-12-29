# Evidence

What was run, and what came back. Every network link is Stellar **testnet**.

Status words used in these documents:

| Word | Meaning |
|---|---|
| `TESTED LOCALLY` | A named test passed on a computer |
| `WORKS ON TESTNET` | There is a testnet transaction for it |
| `SIMULATED` | A labelled stand-in replaces the real thing |
| `WRITTEN` | The code exists but has not been run for real |

## Tools

| Tool | Version |
|---|---|
| Rust | 1.101.0, target `wasm32v1-none` |
| `soroban-sdk` | 30.1.0 |
| Stellar CLI | 30.1.0 |
| Stellar testnet | protocol 30 |
| Node.js | 26.15.1 |
| `@stellar/stellar-sdk` | 17.5.0 |
| `@stellar/freighter-api` | 6.0.2 |
| TypeScript / Vite / Playwright | 7.1.2 / 8.4.6 / 1.66.1 |

`npm audit` reported 0 vulnerabilities on 2026-12-28. `axios` and `semver` are pinned to patched versions through `overrides` in `package.json`.

## Contract tests

Run on 2026-12-28: `cargo fmt --all --check` clean, `cargo clippy --workspace --all-targets` no warnings, `cargo test --workspace` 48 passed, 0 failed.

- **TESTED LOCALLY** `knock_list`: 10 passed, 0 failed. Tests: `starts_clean_and_fresh`, `two_of_three_keepers_flag_and_unflag`, `one_keeper_alone_cannot_flag_or_unflag`, `missing_authorization_is_refused`, `bad_inputs_are_refused`, `warning_expires_by_itself_and_can_be_renewed`, `any_one_keeper_confirms_freshness_but_strangers_cannot`, `keepers_have_no_way_to_move_money`, `constructor_rejects_duplicate_keepers`, `storage_lifetime_is_extended`.
- **TESTED LOCALLY** `knock_pocket`: 30 passed, 0 failed (about 72 s; the random test is the slow one).
  `attack_flagged_buyer_is_refused_unless_owner_accepts_anyway`, `attack_owner_cannot_spend_waiting_money`, `attack_strangers_cannot_open_pay_return_or_back`, `attack_sender_cannot_take_money_back_after_acceptance`, `attack_deal_changed_after_money_knocked`, `attack_wrong_price_and_wrong_coin`, `attack_second_buyer_and_second_payment_are_refused`, `attack_acceptance_repeated_for_a_newer_date_is_refused`, `attack_old_list_is_refused_even_when_accepting_anyway`, `attack_broken_or_strange_list_is_refused`, `attack_one_keeper_alone_cannot_change_the_list`, `attack_warning_expires_by_itself`, `attack_keepers_cannot_move_money_open_or_change_notes`, `attack_buyer_flagged_later_stops_only_that_pocket`, `attack_money_pushed_around_the_door_is_never_the_buyers_payment`, `attack_extra_money_added_is_shown_unknown_and_never_spent`, `attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance`, `attack_call_back_in_during_transfer_fails`, `attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays`, `attack_coin_issuer_takes_back_from_a_waiting_pocket`, `attack_coin_issuer_takes_back_from_an_accepted_pocket`, `honest_pay_accept_spend_part_spend_rest`, `honest_pay_then_refuse_returns_money_only_to_buyer`, `honest_buyer_changes_mind_before_acceptance`, `honest_deal_expires_after_last_day`, `amount_edges_are_refused`, `constructor_refuses_zero_price`, `storage_lifetime_is_extended_and_persistent`, `no_upgrade_or_admin_function_exists`, `random_actions_keep_the_books_balanced`.
  Random test: 60 rounds × 60 actions = 3,600 random actions by owner, three possible buyers, thief, three keepers, issuer and the clock. After every action it checks tracked balances (including burned clawbacks), `real == recorded + unknown - taken_back`, only allowed state changes, and that no accepted note ever changes.
- **TESTED LOCALLY** `knock_factory`: 8 passed, 0 failed. Tests deploy the real pocket wasm from `contracts/knock_factory/fixtures/knock_pocket.wasm`: `create_deploys_a_real_pocket_at_a_known_address`, `every_payment_gets_its_own_address`, `attack_factory_address_cannot_be_taken_first`, `owner_must_approve_creation`, `bad_inputs_are_refused_and_deploy_nothing`, `pockets_are_listed_with_pages`, `factory_has_no_upgrade_function`, `pocket_from_factory_refuses_second_payment_and_keeps_its_rules`.

The two earlier experiments in `reference/` also pass (1 test each). They were never deployed.

## WASM builds

`./scripts/build-contracts.sh` runs `stellar contract build`. A rebuild from a fresh clone on 2026-12-28 gave the same hashes as the code on testnet.

| Contract | Size | SHA-256 of wasm file |
|---|---|---|
| `knock_pocket` | 15,261 bytes | `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da` |
| `knock_list` | 4,931 bytes | `9358947ec160e50c95cf0ec92d09685029184ddd71980ba40e92cad3138420c9` |
| `knock_factory` | 4,138 bytes | `7b4c53d0b7baf632226c51e7da154a5831acbe594b17cc9c296ee3026a461830` |

## Testnet

From the deployment recorded in `deployments/testnet.json` (2026-12-27T18:01:25Z). All 19 transactions were checked on Horizon on 2026-12-28 and returned `successful: true` (ledgers 6474139 to 6474165).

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

### What one pocket costs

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

## Real-pocket check

`npm run test:logic`: 17 checks passed, then 11 of 11 pocket-check tests (also run with Node 22.24.0) and 5 of 5 visitor-address tests.

- The server and browser checks accept KNOCK's code, and refuse other code, a coin, shared code (Protocol 28), an empty address, another list and another coin. If Stellar does not answer, they refuse.
- The 17 checks cover hashing, deal links, tampered links, and that a payment is never sent twice: a lost connection is followed up, and only an expired transaction is replaced.

On testnet, a labelled fake pocket was deployed: `CAZHWNV6QP35OZWEUBMAAKSCZGGZA7TQGKTKRNX4TQ3PYAON5TPEC52I` ([transaction](https://stellar.expert/explorer/testnet/tx/5d407f2fd3737b0cfad0804f7863298229c6ae7a888897ae13ab97782ee7b7d4)). Its `status` answer was identical to the real pocket it copies, `CAOZV6FIWJQ6REW6AHKRWYN7YDG34XR4ZMBHU4DN77IG3H2GK7XBQA5F`. The page and the server refuse the fake and accept the real one.

## Same stolen money, two shops

Recorded 2026-12-28T17:21:40.619Z. Before the press, three buyers paid each shop 500 demo dollars.

| | Ordinary shop | KNOCK shop |
|---|---|---|
| Freeze | [cedc858c](https://stellar.expert/explorer/testnet/tx/cedc858c7f08bde94fa930c5066825ccf5251c6d533de7d4f0bc4ccec0366a8d) | [8e1a67a1](https://stellar.expert/explorer/testnet/tx/8e1a67a1b5c2684c28f3357b2fefaa89272de3ab8a1a712ef35e1ffe6a264e0e), one pocket |
| Paying the supplier | [failed](https://stellar.expert/explorer/testnet/tx/11d1a6a7dbd4935b238f9018ca25e576a46e180f90b93d71aff1facceeabfa81) | [paid](https://stellar.expert/explorer/testnet/tx/782921a0dd11215121735d694e304f7188409b1b3a3aa120fc38727f7fc50949), [paid](https://stellar.expert/explorer/testnet/tx/c7705cf270ce78104eb8853fbaa6c4c02f988034841ae060716c0ebbc21a3613), [failed](https://stellar.expert/explorer/testnet/tx/4adcdd2aaffd13436bc08ac1cd6b057249b53f785436dfd5e8475974034e4803) |
| Can spend | 0 of 1500 | 1000 of 1500 |

The demo coin's issuer has the "revocable" setting, and we play that company.

## Browser tests

`npm run test:e2e` on 2026-12-28: Chromium, three at a time, no retries, Stellar testnet. Each test is a new visitor.

```
Running 18 tests using 3 workers
✓ buyer-owner.spec.ts › owner refuses a waiting payment: the money goes back to buyer 2 and no note is written (46.3s)
✓ buyer-owner.spec.ts › flagged buyer: plain Accept is refused; Accept anyway needs a second step and writes a warned note (53.3s)
✓ buyer-owner.spec.ts › new deal form refuses a zero price without sending anything (1.3s)
✓ fake-link.spec.ts › a fake pocket on testnet is refused by the page and by the server (7.0s)
✓ fake-link.spec.ts › the page refuses a fake even if the server says it is real (2.8s)
✓ fake-link.spec.ts › if Stellar cannot be asked, paying is off (840ms)
✓ buyer-owner.spec.ts › a tampered deal link is refused on the buyer page and fails the proof check (23.0s)
✓ fake-link.spec.ts › the real pocket it was copied from passes, and the buyer sees who they pay (5.1s)
✓ buyer-owner.spec.ts › new deal → buyer 1 pays → owner accepts → pockets → spend 10 → return the rest → proof (1.3m)
✓ list-and-proof.spec.ts › the proof page only accepts a transaction that touched this pocket (21.2s)
✓ list-and-proof.spec.ts › an old list can be confirmed from the door and spend pages, then the owner can go on (1.1m)
✓ shops.spec.ts › one press on a phone-sized screen gives two real results, twice in a row (35.0s)
✓ shops.spec.ts › without a live answer, an earlier run is shown and labelled (1.5s)
✓ visitors.spec.ts › the server refuses other websites, oversized requests and unknown actions (42ms)
✓ visitors.spec.ts › two visitors have their own accounts and cannot act for each other (32.8s)
✓ judge.spec.ts › the six steps run on testnet and show honest refusals and notes (1.8m)
✓ visitors.spec.ts › if a read fails after the money moved, the result stays on screen (43.4s)
✓ visitors.spec.ts › "Not my buyer?" sends the money back and makes the same deal again (43.0s)
18 passed (3.6m)
```

The judge test asks Stellar itself whether each refused attack is a failed transaction. In the old-list test, the displayed list time is moved back two hours; the confirmation and the payments are testnet transactions. The earlier-run test makes the live answer fail on purpose.

## Clean setup without Rust

Run on 2026-12-28 from a new clone, with new keys and without Rust or the Stellar CLI on the path. Installing and deploying took 296 seconds. The app started, refused its own fake pocket, and the two shops gave 0 and 1000 of 1500.

An earlier version of the setup failed once, when testnet dropped a transaction that offered the minimum fee. The scripts now offer more, and rebuild a transaction once it has expired.

## Checks on GitHub

[Run on 2026-12-29](https://github.com/Mrcube3/KNOCK/actions/runs/52418650462) for commit `fb99294`. All three passed:

- Web: build, logic and pocket-check tests, and the Docker image build
- Contracts: format, Clippy with warnings as errors, 48 tests
- Pocket hash: a Linux build gave the same three hashes as `contracts/wasm`

The same day, a new clone of `main` was set up without Rust and with new keys in 304 seconds. All 18 browser tests passed against it.

## Security checks

- **Secrets:** the twelve throwaway keys in `.env` were compared with all tracked files, the full git history and the built pages: no match.
- **Hostile deal text:** pages build their content from text nodes and never use `innerHTML`. Links made from data must point to a page of this app or to Stellar Expert testnet.
- **Test accounts:** each visitor and run has its own, and one visitor cannot act on another's pocket or run. Tested with two visitors at once.
- **Visitor limits:** on a running server, two addresses had separate limits, and a visitor adding a made-up address header stayed blocked. Not yet tried behind a real host's proxy.
- **Requests:** other websites, requests over 64 KB and unknown actions are refused.
- **Not audited.** No third party has reviewed this code.

## Not verified

- The Docker image builds on GitHub, but it has not been run on a host yet.
- The Freighter wallet buttons are `WRITTEN`. No test has driven the real extension.
- No physical phone or tablet has been used. Layout was checked in Chromium at phone widths.
