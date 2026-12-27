# KNOCK evidence

Format: claim — status — command or link — date.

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
| `@stellar/stellar-sdk` | `17.5.0` | `npm view @stellar/stellar-sdk version` |
| `typescript` | `7.1.2` | `npm view typescript version` |
| `vite` | `8.4.6` | `npm view vite version` |
| `@playwright/test` | `1.66.1` | `npm view @playwright/test version` |
| `@creit.tech/stellar-wallets-kit` | `2.8.0` | `npm view @creit.tech/stellar-wallets-kit version` |
| `@stellar/freighter-api` | `6.0.2` | `npm view @stellar/freighter-api version` |
| `react` | `19.3.1` | `npm view react version` |
| Network | registry.npmjs.org 200, soroban-testnet.stellar.org 405 (reachable, GET on root not allowed), friendbot 400 (reachable, missing params), github.com 200 | `curl -sS -m 10 -o /dev/null -w "%{http_code}" <url>` |

Note: Homebrew could not install Node (`/usr/local/var/homebrew` permission denied). Node was installed from the official nodejs.org tarball into `~/.local/node-v26.15.1-darwin-x64` and symlinked into `~/.local/bin`. That folder is outside the project; nothing else there was changed.

## Reference code (Gate 0)

- Claim: `reference/knock_door` passes its experiment test — **TESTED LOCALLY (reference only, not audited, never on testnet)** — `cd reference/knock_door && cargo test -- --nocapture` — 2026-12-27.
  Output: `test test::attacks ... ok`, `test result: ok. 1 passed; 0 failed`. Printed lines include: known thief knocks with 500 → refused (Flagged); spending money still at the door → refused; Tunde pushes it back → done; deal swapped → refused; list 2 hours old → refused; clean 500 accepted, note written, time 1007200 list 1 warned false; sender takes it back after yes → refused; accepting twice → refused; flagged later → that pocket stops, note unchanged; other pocket still pays 300; stranger pushes 77 → lies there; somebody else tries to open or pay → refused.
- Claim: `reference/knock_full_slot` passes its experiment test — **TESTED LOCALLY (reference only)** — `cd reference/knock_full_slot && cargo test -- --nocapture` — 2026-12-27.
  Output: `test test::door ... ok`, `test result: ok. 1 passed; 0 failed`. Printed lines: slot full 500/500 stranger pushes 1 → REFUSED; makes room for 200 → went in; one more → REFUSED; spends 100 and forgets to shrink slot → went in; spends and shrinks → REFUSED; coin company takes back 50 → not possible for this slot; empty wallet no slot → REFUSED; newer contract wallet → went in: no door possible there.

## SDK / API evidence (files read before first use)

- `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/soroban-sdk-30.1.0/src/deploy.rs` lines 244–260 (`with_current_contract`), 502 (`deployed_address`), 539 (`deploy_v2`, deprecated), 583 (`deploy_contract(ContractExecutable, args)`).
- `.../soroban-sdk-30.1.0/src/lib.rs` / `deploy.rs` line 221: `ContractExecutable::Wasm(BytesN<32>)` is the fixed-code-hash executable; `ExternalRef` is the shared changeable one (not used).
- `.../soroban-sdk-30.1.0/src/storage.rs` lines 414, 430, 529, 635 (`extend_ttl`), 720–750 (testutils `get_ttl`).
- `.../soroban-sdk-30.1.0/src/token.rs` lines 160/330 (`transfer`), 450–485 (`set_authorized`, `clawback`), client name `StellarAssetClient` (line 260).
- `.../soroban-sdk-30.1.0/src/crypto.rs` line 133 (`sha256`), `src/xdr.rs` lines 48–104 (`ToXdr` for `IntoVal` types).
- `.../soroban-sdk-30.1.0/src/env.rs` lines 1270 (`register_stellar_asset_contract_v2`), 1398–1470 (`set_auths`, `mock_auths`), 1544 (`mock_all_auths`), 1896 (`as_contract`).
- `.../soroban-sdk-30.1.0/build.rs`: wasm builds require `STELLAR_CLI_VERSION` 30+; hence builds go through `stellar contract build`.
- Build script output: `stellar contract build` shakes the contract spec before writing the wasm.

## Contract tests (Gates 1 and 2)

Command: `cd contracts && cargo fmt --all -- --check && cargo clippy --all-targets && cargo test --workspace` — 2026-12-27.

- **TESTED LOCALLY** `knock_list`: 10 passed, 0 failed. Tests: `starts_clean_and_fresh`, `two_of_three_keepers_flag_and_unflag`, `one_keeper_alone_cannot_flag_or_unflag`, `missing_authorization_is_refused`, `bad_inputs_are_refused`, `warning_expires_by_itself_and_can_be_renewed`, `any_one_keeper_confirms_freshness_but_strangers_cannot`, `keepers_have_no_way_to_move_money`, `constructor_rejects_duplicate_keepers`, `storage_lifetime_is_extended`.
- **TESTED LOCALLY** `knock_pocket`: 30 passed, 0 failed (about 72 s; the random test is the slow one).
  `attack_flagged_buyer_is_refused_unless_owner_accepts_anyway`, `attack_owner_cannot_spend_waiting_money`, `attack_strangers_cannot_open_pay_return_or_back`, `attack_sender_cannot_take_money_back_after_acceptance`, `attack_deal_changed_after_money_knocked`, `attack_wrong_price_and_wrong_coin`, `attack_second_buyer_and_second_payment_are_refused`, `attack_acceptance_repeated_for_a_newer_date_is_refused`, `attack_old_list_is_refused_even_when_accepting_anyway`, `attack_broken_or_strange_list_is_refused`, `attack_one_keeper_alone_cannot_change_the_list`, `attack_warning_expires_by_itself`, `attack_keepers_cannot_move_money_open_or_change_notes`, `attack_buyer_flagged_later_stops_only_that_pocket`, `attack_money_pushed_around_the_door_is_never_the_buyers_payment`, `attack_extra_money_added_is_shown_unknown_and_never_spent`, `attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance`, `attack_call_back_in_during_transfer_fails`, `attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays`, `attack_coin_issuer_takes_back_from_a_waiting_pocket`, `attack_coin_issuer_takes_back_from_an_accepted_pocket`, `honest_pay_accept_spend_part_spend_rest`, `honest_pay_then_refuse_returns_money_only_to_buyer`, `honest_buyer_changes_mind_before_acceptance`, `honest_deal_expires_after_last_day`, `amount_edges_are_refused`, `constructor_refuses_zero_price`, `storage_lifetime_is_extended_and_persistent`, `no_upgrade_or_admin_function_exists`, `random_actions_keep_the_books_balanced`.
  Random test: 60 rounds × 60 actions = 3,600 random actions by owner, three possible buyers, thief, three keepers, issuer and the clock. After every action it checks tracked balances (including burned clawbacks), `real == recorded + unknown - taken_back`, only allowed state changes, and that no accepted note ever changes.
- **TESTED LOCALLY** `knock_factory`: 8 passed, 0 failed. Tests deploy the real pocket wasm from `contracts/knock_factory/fixtures/knock_pocket.wasm`: `create_deploys_a_real_pocket_at_a_known_address`, `every_payment_gets_its_own_address`, `attack_factory_address_cannot_be_taken_first`, `owner_must_approve_creation`, `bad_inputs_are_refused_and_deploy_nothing`, `pockets_are_listed_with_pages`, `factory_has_no_upgrade_function`, `pocket_from_factory_refuses_second_payment_and_keeps_its_rules`.

## WASM builds

Command: `./scripts/build-contracts.sh` (runs `stellar contract build` and refreshes the pocket fixture) — 2026-12-27.

| Contract | Size | SHA-256 of wasm file | Exported functions |
|---|---|---|---|
| `knock_pocket` | 15,261 bytes | `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da` | see `stellar contract info interface --wasm contracts/target/wasm32v1-none/release/knock_pocket.wasm` |
| `knock_list` | 4,931 bytes | `9358947ec160e50c95cf0ec92d09685029184ddd71980ba40e92cad3138420c9` | see interface command |
| `knock_factory` | 4,138 bytes | `7b4c53d0b7baf632226c51e7da154a5831acbe594b17cc9c296ee3026a461830` | built output: `__constructor, address_for, create, list, pocket_count, pockets, wasm_hash` |

## Testnet (Gate 3)

Nothing deployed yet. **BLOCKED**: rule 14, waiting for the owner's clear yes.

## Pages and browser tests (Gates 4–6)

PLANNED. Not written yet.
