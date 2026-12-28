# KNOCK decisions

Newest first. One line each: what, why.

## App and tests

- **Vanilla TypeScript + Vite, no React.** Why: seven small pages with plain DOM helpers; fewer moving parts and a smaller bundle. No router library: a tiny hash router keeps deal data in the URL fragment.
- **A pocket is checked twice before anyone can pay.** The page reads the contract's code hash from Stellar's public RPC, without a library and without the KNOCK server. The server makes the same check, then checks the list and the coin. Why: a fake pocket can copy every answer a real one gives, so asking the contract proves nothing.
- **The page also shows whose pocket it is.** Why: a thief can make a real pocket for themselves. Code can prove what it is, not who owns it.
- **All transactions are built in the server (`app/server`, one file per job).** The browser only calls `/api`, makes the pocket check, and asks Freighter to sign. Why: no secret can reach the page.
- **Every visitor and every run has its own accounts, derived from one secret seed.** Why: two judges cannot disturb each other, there is one secret to protect, and nothing to store. Only the two-shops runs are prepared ahead, because they need about 45 seconds of payments.
- **The server picks the accounts, the recipient and the pockets.** The one thing a visitor chooses is the price and text of their own new deal, up to 500 test dollars. Why: without that, New deal would not be a demo of a deal.
- **Keepers and the coin's issuer sign, but the run's own account sends.** Why: an account can only send one transaction at a time, so shared senders would make visitors wait for each other.
- **The two-shops demo has its own coin.** Why: freezing needs the issuer's "revocable" setting, and the main test dollar was made without it.
- **Refused attacks on the judge pages are sent on purpose.** Their resources are recorded from a version of the call that is allowed. Why: a judge can open the failed transaction. In normal use, an action that would fail is never sent.
- **Account lookups use RPC, not Horizon.** Why: Horizon's account pages were failing on testnet on 28 December 2026. Horizon is only used for transactions older than the roughly 7 days RPC keeps.
- **Deal text and its secret travel only after `#` and stay in the browser.** Pages use hash routes (`#/pay/<pocket>?deal=…`, `#/door/…`, `#/proof/…`); the server only receives public addresses, hashes and amounts. Why: fragments are not sent to servers or written in server logs.
- **In normal use, refusals are simulation answers.** The server simulates first. If the contract would refuse, nothing is sent and the page says so.
- **Test accounts are signed by the server and labelled on screen.** The contract rules still apply to them.
- **Pockets are listed newest first.** The factory appends each new pocket to its list, so the server's `/api/pockets?newest=1` reads the factory pages from the end. Spend page walks back up to 5 pages to find accepted pockets with money left. Why: the owner sees the newest payment first without one endless list.
- **Browser tests run three at a time on testnet, with no retries.** Every test is a new visitor with its own accounts, so they also prove that visitors do not disturb each other.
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
