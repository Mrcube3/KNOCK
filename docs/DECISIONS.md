# KNOCK decisions

Newest first. One line each: what, why.

## App and tests

- **Vanilla TypeScript + Vite, no React.** Why: seven small pages with plain DOM helpers; fewer moving parts and a smaller bundle. No router library: a tiny hash router keeps deal data in the URL fragment.
- **All Stellar SDK and RPC work lives in the local Node server (`app/server/server.mjs`).** The browser only calls `/api/*` and, for the Freighter path, asks the extension to sign via `@stellar/freighter-api`. Why: no secret key can reach the browser bundle, input checks live in one place, and pages stay simple.
- **Deal text and its secret travel only after `#` and stay in the browser.** Pages use hash routes (`#/pay/<pocket>?deal=…`, `#/door/…`, `#/proof/…`); the server only receives public addresses, hashes and amounts. Why: fragments are not sent to servers or written in server logs.
- **Contract refusals are real simulation answers.** `/api/tx/prepare` and the server-signed actions simulate first; a refusal returns `{ ok:false, refused:true, sent:false, error }`, no transaction is sent and no hash exists. Pages show "Refused by the contract (simulation only — nothing was sent)" with no tx link. Why: honest failures, no fake links.
- **Throwaway test accounts are signed by the local server and labelled on screen.** Used by the "use a throwaway test account" buttons and the judge page. They are testnet-only keys from `.env`; the contract rules still apply to them. The server binds to `127.0.0.1` by default.
- **Pockets are listed newest first.** The factory appends each new pocket to its list, so the server's `/api/pockets?newest=1` reads the factory pages from the end. Spend page walks back up to 5 pages to find accepted pockets with money left. Why: the owner sees the newest payment first without one endless list.
- **Playwright test-harness endpoints (`/api/test/keeper-confirm`, `/api/test/flag`, `/api/test/unflag`)** keep the made-up test list in a known state before tests. They accept only our own throwaway test accounts and sign only with the throwaway keeper keys; `keeper-confirm` is also behind the "Confirm the list as test keeper" button, shown only when the list is old. The other two are not linked from any page.
- **Playwright uses the full Chromium build (`channel: 'chromium'`), one worker, zero retries.** Every action is a real testnet transaction; tests must not race each other or hide flakes behind retries.
- **`scripts/test-logic.mjs` runs the browser TypeScript directly with Node's built-in type stripping** (Node 22.18 or newer) (`app/src/deal.ts` imports `./sha256.ts`), so no extra test runner or build step is needed to check the browser hash against Node's `crypto`.

- **The proof page ties a transaction to its pocket.** The server decodes the transaction from Horizon and looks for a call on this pocket, the factory call that created it, or test dollars sent to its address. For the call that wrote the note, its time must also equal the note's time. Why: a successful transaction from another pocket proves nothing about this one.

- **Transactions offer up to 0.01 test XLM for inclusion, and expired ones are rebuilt.** Why: testnet drops minimum-fee transactions when it is busy. A new transaction is only built once a ledger has closed after the old one's time limit, so nothing can be paid twice.

## Contracts

- **One pocket contract per deal, owned by the factory's deployment.** Pocket address = hash(factory address, sha256("knock_pocket" + owner + salt)). Why: each payment gets its own address; only the owner's authorization can create at that address, so nobody can take it first; `address_for` predicts it.
- **Factory deploys `ContractExecutable::Wasm(wasm_hash)` with `deploy_contract`.** Why: fixed code hash, no upgrade function, and not the shared changeable executable kind (protocol 28 `ExternalRef`).
- **`back(by: Address)` instead of `back()`.** Why: the buyer or the owner may call it before acceptance, and Soroban `require_auth` either passes or traps; naming the caller lets us check "is buyer or owner" first, then require that caller's auth. The money always goes only to the buyer.
- **`knock(from)` takes no amount or coin.** Why: price, coin and deal fingerprint are fixed in the constructor. The buyer signs this pocket's `knock` call, which is the approval of that fingerprint. The contract measures the balance before and after the transfer and requires exactly the price to arrive.
- **State is saved before any token transfer** (`knock`, `back`, `pay`, `return_to_sender`, `accept_unknown`). Why: checks-effects-interactions; a failed check after the transfer reverts the whole call anyway. Soroban's host also refuses re-entry into a contract already on the call stack (seen in the ReentrantToken test), and the test verifies every callback attempt fails.
- **`accept_unknown()` only when no buyer payment and no note exist** (state Empty, or Returned without a note). Why: an accepted note can never be rewritten. Extra money pushed around a pocket that has a buyer payment stays "unknown" and unspendable forever.
- **`pay` uses `min(left, real balance)` and refuses while the buyer is flagged or the list is old/broken.** Why: real balance covers clawback by the issuer; refusing an old list follows "never treat an old list as green". A pocket accepted as `sender unknown` has no address to look up, so it is not list-checked.
- **`return_to_sender()` closes the pocket (state Returned, left = 0), returns `min(left, real)` to the buyer, works while flagged and with an old list, and leaves the note unchanged.** Why: "works even when flagged"; a closed pocket cannot be spent again by mistake.
- **`open` refuses after `last_day` (Expired); `back` still works after `last_day`.** Why: "after the last day, an unpaid pocket closes; waiting money can always be taken back by the buyer".
- **List freshness check:** version must be > 0, `confirmed <= now`, `now - confirmed <= 3600`; otherwise `BadList` or `OldList`. A list that traps makes the call fail. Why: refuse on strange data, never accept by default.
- **`look` returns a struct** `{flagged, version, confirmed, reason, since, ends}`; the pocket mirrors the same struct. A `flag`/`unflag` bumps version and refreshes `confirmed`; `confirm` by any one keeper refreshes `confirmed` without bumping version. Version starts at 1. Warning is active while `now <= ends`; reason must be non-zero; `ends` must be in the future.
- **Keepers are three distinct addresses fixed in the list constructor.** Two distinct keepers must authorize `flag`/`unflag`; any one keeper can `confirm`. The list has no token calls at all.
- **TTL constants:** extend when below 518,400 ledgers (~30 days at 5 s), extend to 1,555,200 ledgers (~90 days). Applied to every persistent entry write and to instance storage.
- **`MaybeNote { NoNote, Note(Note) }`** is used instead of `Option<Note>` because `#[contracttype]` does not support `Option` around a user contract struct.
- **`status()` returns one struct** with config, state, recorded left, real balance, unknown, taken_back, expired, spent, returned and note, so pages need one chain read.
- **Pocket wasm fixture committed at `contracts/knock_factory/fixtures/knock_pocket.wasm`** (15,261 bytes). Why: factory tests must deploy real pocket wasm; `scripts/build-contracts.sh` refreshes it. This is standard practice in Soroban examples (doctest fixtures).

## Tooling

- **WASM builds go through `stellar contract build`**, not plain `cargo build`: soroban-sdk 30.1.0's build script requires `STELLAR_CLI_VERSION` 30+ and the CLI shakes the contract spec.
