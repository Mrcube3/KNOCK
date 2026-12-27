# KNOCK status

Updated: 2026-12-27 (evening, Lagos time). Session lead: AI agent (OpenCode / DeepSeek V4.1 Flash). Owner: @maris.

## Gate board

| Gate | State | Notes |
|---|---|---|
| 0. Truth check | PASSED | Reference tests re-run, tools verified, docs and agent files created |
| 1. Pocket | PASSED | 30 pocket tests incl. all attack tests, honest flows and 3,600-action random test |
| 2. List and factory | PASSED | 10 list tests, 8 factory tests; all three WASM files build with `stellar contract build` |
| 3. Testnet | **WAITING FOR OWNER YES** | Rule 14: first testnet deployment needs a clear yes. Deploy script is the next task |
| 4. Pages | PLANNED | Not written yet |
| 5. Proof | PLANNED | Not written yet |
| 6. Judge page | PLANNED | Not written yet |
| 7. Release | PLANNED | Not ready |

## What works (TESTED LOCALLY)
- `contracts/knock_list`: three keepers, two must agree to flag/unflag/renew; warnings expire by themselves; any one keeper confirms freshness; `look` returns flagged, version, confirmed and warning details.
- `contracts/knock_pocket`: one contract per deal. `knock`, `open(deal, even_if_flagged)`, `back(by)`, `pay(to, amount)`, `return_to_sender()`, `accept_unknown()`, `note()`, `status()`. States: Empty, Waiting, Accepted, Returned. Allowed and forbidden transitions are tested.
- `contracts/knock_factory`: `create` deploys a real `knock_pocket` from one fixed WASM hash at a deterministic address derived from the factory and (owner, salt). `address_for` predicts it; `pockets(owner, page, page_size)` paginates; `pocket_count`.
- Storage TTL (persistent data + instance) is extended on every write; notes, records and warnings never live in temporary storage.

## What is blocked
- First testnet deploy: BLOCKED by rule 14 until the owner says yes.

## Decisions worth knowing (see DECISIONS.md)
- `back(by)` takes the caller address so buyer or owner can call it; the address must be the buyer or the owner and must authorize.
- Unknown pushed money can be accepted with `accept_unknown()` only when the pocket has no buyer payment and no note yet (state Empty, or Returned without a note). Extra money pushed into a pocket that has a buyer payment stays labelled "sender unknown" and unspendable.
- `pay` also refuses when the list is old or broken (never treat an old list as green), except for a pocket accepted as "sender unknown" (there is no address to look up).
- `return_to_sender()` needs the owner, works while the buyer is flagged and even when the list is old, sends what is really left to the buyer, and closes the pocket (state Returned). The note stays unchanged.

## Next step
1. Owner says yes → deploy to testnet with throwaway keys (`scripts/deploy.mjs`).
2. Record every testnet link in `docs/EVIDENCE.md` and `deployments/testnet.json`.
3. Build the web pages (buyer, owner, proof, judge) and Playwright tests.

## Helpers
`.claude/agents/` holds the four helper role files (contract-engineer, app-engineer, attacker, truth-checker). This session's harness had no subagent runner for them, so the lead did the four jobs itself in order (rule in section 3).
