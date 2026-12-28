# KNOCK — a wallet with a door

**Money waits at the door until you say yes, so nobody can drop stolen money into the money you spend.**

## The problem

In crypto, anyone can usually send you money. If it was stolen, your wallet can be frozen even if you did nothing wrong, and later you cannot easily show what you sold or what you knew.

## The solution

Every deal gets its own small Stellar contract ("pocket") at its own address. A buyer pays the exact price into that pocket. The money is **not the owner's until the owner accepts it**: the owner checks the test stolen-money list, then accepts, and the contract writes a note dated by Stellar. Each accepted payment lives alone at its own address, so a later flag stops that one pocket while other pockets keep working. Refused money goes back only to the buyer. Money pushed straight into a pocket without the page is shown as **"sender unknown"** forever — never counted as the buyer's payment. KNOCK is for refusing bad money, never for hiding it: no mixing, no hiding senders.

> **Testnet only.** Everything here uses throwaway Stellar testnet keys and our own labelled **test dollars** (asset code `KNOCKUSD`). No real money, no mainnet, no real stolen-money data. Not audited; not production-ready.

---

## 1. Try it

**Live site:** none yet — putting the site online needs the owner's separate yes (rule 14). Run it locally.

**One command, from a clean clone** (Node 22.12+, Rust with the `wasm32v1-none` target, Stellar CLI 30.x, internet):

```bash
npm install && npm run deploy && npm start
```

Then open **http://127.0.0.1:8787**.

What that command does (about 3 minutes, first run):
1. `npm install` — installs `@stellar/stellar-sdk` 17.5.0 and the build/test tools.
2. `npm run deploy` — rebuilds the three contracts with `stellar contract build`, creates any missing **throwaway** testnet keys in a git-ignored `.env`, funds them from Friendbot, deploys `knock_list`, `knock_factory` and our test dollar Stellar Asset Contract (`KNOCKUSD`) to Stellar **testnet**, runs real accepted / refused / flagged-later flows, and writes `deployments/testnet.json`.
3. `npm start` — builds the pages with Vite and starts the local server on `http://127.0.0.1:8787` (bound to localhost by default).

Testnet is reset from time to time: rerun `npm run deploy` to rebuild and redeploy everything with the same throwaway keys.

Prefer not to run anything? Every contract ID and transaction below opens on **Stellar Expert testnet** without a local install. You can also check our recorded deployment in [`deployments/testnet.json`](deployments/testnet.json), which stores ready-made buyer/owner/proof page links (test deals only).

Check the tests yourself:

```bash
npm run test:contracts   # Rust: list 10, pocket 30, factory 8 passed (about 75 s)
npm run test:logic       # 14 checks: browser SHA-256 and deal links vs Node crypto
npm run test:e2e         # Playwright, Stellar testnet: 6 passed (about 4.3 min)
```

Real outputs are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

---

## 2. What the judge should press, in order

Open `http://127.0.0.1:8787`, then:

1. **Try to break it** (in the top bar; `#/judge`) → press **Start the run**. In about 40 seconds the server creates three fresh pockets (A, B, C) for the throwaway test owner, confirms the made-up test list fresh, and puts the test thief on it. Then press the six buttons **in order** (each turns into "Done"; about 1.6 minutes total):
   1. **Test thief pays pocket C** → flagged buyer pays 25 test dollars; money waits at the door.
   2. **Owner tries Accept, then refuses** → plain Accept is **refused by simulation only** (`Flagged (pocket contract error 4)`, no transaction link, no note). The owner then refuses: the 25 goes back to the thief and no note is written.
   3. **Buyer 1 pays A, owner accepts** → money waits, then the owner accepts and the contract writes a dated note (from buyer 1, 25 test dollars, warned: no).
   4. **Flag buyer 1, try A, spend from B** → two keepers flag buyer 1. Spending from pocket A is **refused by simulation only** and A's note stays the same. At the same time buyer 2 pays pocket B, the owner accepts and spends 10 test dollars — a separate pocket with a separate buyer still pays (15 left).
   5. **Return the rest of pocket A** → the owner returns the remaining 15 to the flagged buyer 1. It works while flagged; A's note is unchanged.
   6. **Push 30 to C, accept unknown money** → 30 test dollars are sent straight to pocket C's address without `knock`. The pocket shows it as **sender unknown**. The owner accepts; the note says **"sender unknown"** forever (no buyer, no deal fingerprint, no list check).
   Reloading the page keeps the run (stored in the browser tab's session storage).

2. **Proof page** (`#/proof/...`): open a proof link from the result boxes or from `deployments/testnet.json` (`flows.accepted.pagePaths.proof`). It shows:
   - **Check 1** — the browser re-hashes the deal text from the link and compares it with the fingerprint fixed in the pocket contract: **MATCH**.
   - **Check 2** — the dated note written by the contract (buyer, coin, amount, fingerprint, time knocked, time accepted, list version, warned, accepted anyway).
   - **Check 3** — "Transaction found and it succeeded" (checked with Stellar Horizon).
   With a tampered link (the deal text in the `#` part edited, same pocket), Check 1 says **does NOT match** (NO MATCH) and the buyer page disables paying. The page also says: *"This does not stop a freeze and is not legal advice."*

3. **Optional, the full buyer and owner journey** (about 1 minute, real testnet):
   - **New deal**: "What is sold" e.g. `one used bicycle`, price `25` test dollars, last day in the future, **Who owns the pocket** → *Test owner account (server signs)* → **Create pocket and links**. You get three links: buyer, owner, proof.
   - Open the **buyer link** → *Or pay as a test buyer (server signs)* → **Pay as this test buyer** next to buyer 1. The money waits at the door ("Money is waiting at the door", list: "not on this list at this time").
   - Open the **owner link (At the door)** → **Accept the payment**. The note appears with a Stellar date.
   - **Pockets** lists each accepted payment and what is left. **Spend** → choose a pocket, press **Fill test merchant address**, amount `10`, press **Pay from this pocket** → 15 left; trying to spend more than is left is refused by the form.
   - Back on **At the door**, **Return what is left…** needs the clear second step (**Yes, return it to the buyer**); the pocket becomes Returned and the note is unchanged.
   - **Proof** shows MATCH, the note and the transaction check.

Wrapper note: the **"My Freighter wallet"** path is `WRITTEN` and calls the real `@stellar/freighter-api` 6.0.2, but it was **not exercised end-to-end** in tests. The tested path uses the labelled throwaway test accounts signed by the local server. Never treat this local server as a wallet for real money: it has none and never touches mainnet.

Design note: the pages use a clean white canvas with soft violet light, deep indigo ink, bold grotesk headlines, pill-shaped actions and an indigo-to-violet arch/door mark. The first pass took editorial cues from the Nouvelle Parfumerie Gandour website case study at dd.nyc; the final palette and controls were refined toward the notarity.com landing screenshot the owner shared. Only the general design direction was borrowed — no assets, images, copy or code from either site are used. Typefaces are self-hosted open-source fonts: **Inter Variable** and **Instrument Sans Variable** (SIL Open Font License 1.1; woff2 files and licence texts in `app/public/fonts/`), served from this app with no third-party font requests. Screen readers and small phones get the same pages: the layout is responsive down to 320px, controls are at least 44px tall on phones, and secondary detail sits in collapsed sections.

---

## 3. Contract IDs and transactions (Stellar testnet)

From the latest deploy recorded in [`deployments/testnet.json`](deployments/testnet.json) (`2026-12-27T18:01:25.391Z`). All links go to `stellar.expert/explorer/testnet`.

### Contracts

| Thing | Contract ID | Explorer |
|---|---|---|
| Stolen-money list (`knock_list`) — three keepers, 2-of-3 to flag/unflag | `CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K` | [open](https://stellar.expert/explorer/testnet/contract/CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K) |
| Factory (`knock_factory`) — one pocket per deal, deterministic address | `CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO` | [open](https://stellar.expert/explorer/testnet/contract/CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO) |
| Test dollar Stellar Asset Contract (`KNOCKUSD`, 7 decimals, throwaway issuer `GB35GFURRLUV7SCSBB2KES2ZUAOXT3KVYQ47CJ22UV3TARRBVOOFAZMT`) | `CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG` | [open](https://stellar.expert/explorer/testnet/contract/CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG) |

WASM builds (hash of the built file = hash uploaded on chain): `knock_pocket` 15,261 bytes `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da`; `knock_list` 4,931 bytes `9358947ec160e50c95cf0ec92d09685029184ddd71980ba40e92cad3138420c9`; `knock_factory` 4,138 bytes `7b4c53d0b7baf632226c51e7da154a5831acbe594b17cc9c296ee3026a461830`.

Deploy transactions: [upload pocket wasm](https://stellar.expert/explorer/testnet/tx/88d38d6037a0c5e897246cb6e48cc211d9d0347f14aed0871b5462b6a63d2d77) · [upload list wasm](https://stellar.expert/explorer/testnet/tx/2caebe4d9c7e1e096983b258003a848f4aa51735a7dbd8284fdb248b5a66139a) · [upload factory wasm](https://stellar.expert/explorer/testnet/tx/7ffaf36d43653a7d6110caaefbb7b2b27af7c4aa3c8135e543f4931e53fc4e1d) · [deploy list](https://stellar.expert/explorer/testnet/tx/cfc1bab2a1920f7960e96fc9ecf0d9691bc1a63fdff41bbfac030cc928d2d05e) · [deploy factory](https://stellar.expert/explorer/testnet/tx/8067efda07f6c89f46d19591dadb87297b40f4f2a95e92689b742b7c095ee770).

### Accepted payment — deal 1 ("one used bicycle", 25 test dollars)

Pocket `CC5LY4T3YKEJN4JS6KVAO5M36U6YU3I7MJOZXAMDUFMGN7YOV2S2PP6K`, deal fingerprint `a4c9162d1da78d456f155396a3e487e7e77bd3d708d0e293a9dddf835ca35b8c`.

| Step | Transaction |
|---|---|
| Create pocket | [bc17f615…a01](https://stellar.expert/explorer/testnet/tx/bc17f6156d30e60c0c92f3137abeb0a57a6f9356ced353f340831091fbd8aa01) |
| Buyer 1 knocks (pays 25) | [49ae4e1d…875](https://stellar.expert/explorer/testnet/tx/49ae4e1d506a27512ae40fed8588cb0120981b620fd8515f3c60eac210a06875) |
| Owner accepts (writes dated note) | [147ad57f…4b7](https://stellar.expert/explorer/testnet/tx/147ad57f4dd86afc6dafb61b3321c4a8a1aeeeda12148aca387e2588fbc614b7) |
| Owner spends 10 to test merchant | [4dca3a3c…499](https://stellar.expert/explorer/testnet/tx/4dca3a3c6674e31eaba50eacea9a1d893c7d1dfb1e00a8813b7893a8e05ae499) |

After that accepted flow the deploy script read back: state Accepted, 15 test dollars left recorded for the buyer, 10 spent. (A later flagged-later step returns the remaining 15 to buyer 1.)

### Refused payment — deal 3 (flagged thief, 25 test dollars)

Pocket `CAJFOICFYILRFL237QEH4BLM7JU4DE7HXDWCVYY23372RYBEXPPZB6GK`, fingerprint `df4bdbf02ca34192e693dff2ab37cf19562d27be051a439ee229e2d9346a613b`.

| Step | Transaction / result |
|---|---|
| Two keepers flag the test thief | [09378d8d…81e](https://stellar.expert/explorer/testnet/tx/09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e) |
| Create pocket | [897d1c3a…fe3](https://stellar.expert/explorer/testnet/tx/897d1c3a96f21a5b7fb489b2cc592bd8e3e9b74436c438b0f7f3b5c343e7efe3) |
| Flagged thief knocks (money waits at the door) | [6cae1a28…d0b](https://stellar.expert/explorer/testnet/tx/6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b) |
| Owner tries a **plain Accept** | **Refused by simulation only:** `Flagged (pocket contract error 4)` — nothing was sent, no transaction hash exists |
| Owner refuses (`back`); 25 returns to the thief, no note | [e4f1f614…c94](https://stellar.expert/explorer/testnet/tx/e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94) |

Read back after the flow: state Returned, real balance 0, recorded left 0, note `null`.

### Flagged later — pocket 1 stops, pocket 2 still pays

Buyer 1 is flagged **after** pocket 1 was accepted:
- Two keepers flag buyer 1: [f21c778d…433](https://stellar.expert/explorer/testnet/tx/f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433)
- Owner tries to spend 1 from pocket 1: **refused by simulation only** — `Flagged (pocket contract error 4)`, no transaction, no hash. Pocket 1's note was compared before and after flagging and is identical.
- Owner returns the remaining 15 to buyer 1 (works while flagged, note unchanged): [beb8f3ac…9a60](https://stellar.expert/explorer/testnet/tx/beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60)

Pocket 2 — deal 2 ("two hours of tutoring", buyer 2, pocket `CCG2UHP33EOWLYLAH7ZADOUZ4IYI5I4ULHULW6GRAJQTSDQQ5OKRQ7MA`):
- [Create](https://stellar.expert/explorer/testnet/tx/65be33e2747f4ecc778592b2ee2db6d104b0cd9af601cf23face8d84f2bb1d29) · [Buyer 2 knocks](https://stellar.expert/explorer/testnet/tx/c4d470f4b9744ce39b4365a8775cd1b63d6d8dabf24599a620ab063f54dbc725) · [Owner accepts](https://stellar.expert/explorer/testnet/tx/c9be58aa7976916def942cb2fa729bfd7198ef669636ca1930f14dc5752b6298) · [Owner spends 10 to test merchant](https://stellar.expert/explorer/testnet/tx/8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa) — 15 left.

All 19 transaction hashes in `deployments/testnet.json` were checked against Horizon testnet and returned `successful: true` (ledgers 6474139–6474165). See [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

**What one pocket costs on testnet** (real `fee_charged` from Horizon testnet, 1 XLM = 10,000,000 stroops): create one pocket **0.1409658 XLM**; buyer knocks **0.0161221 XLM**; owner accepts **0.0492159 XLM**; owner spends **0.0009183 XLM**; owner refuses (`back`) **0.0008334 XLM**; deploy list **0.0519502 XLM**; deploy factory **0.0319915 XLM**. Test XLM came from Friendbot and has no real value.

---

## 4. How it works

```
             pays exact price + approves fingerprint                 accepts (checks fingerprint + fresh list)
  Buyer  ───────────────────────────────────▶  ┌──────────────────────────┐  ◀───────────────────────────  Owner
                                                │  Pocket for ONE deal     │
                                                │  own contract address    │── open() ──▶ Accepted + dated note
                                                │  fixed owner, coin,      │
                                                │  price, fingerprint,     │── pay(to, amount) ──▶ refused if buyer flagged now
                                                │  last day, list          │── return_to_sender() ─▶ back to buyer, even if flagged
                                                │  no upgrade, fixed wasm  │
                                                └──────────────────────────┘
                                                   │ before acceptance
                                                   ├── back(by) ──▶ money goes ONLY to the buyer
                                                   └── after last day, unpaid pocket closes (buyer can still take money back)

  List contract: 3 keepers, 2 must agree to flag/unflag; warning has reason, date, end date and expires by itself;
                 any keeper confirms freshness; list older than 1 hour or broken/strange ⇒ accept is refused.
  Direct push into a pocket = "sender unknown" (a contract is not told who sent coins); extra money above price = unknown too;
                 unknown money can be accepted only with a note saying "sender unknown" forever, never counted as the buyer's payment.
```

- **Factory** `create(owner, deal, coin, price, last_day, salt)` requires the owner's auth and deploys a real pocket at a deterministic address `hash(factory, sha256("knock_pocket" + owner + salt))`, fixed to one WASM hash (`ContractExecutable::Wasm`), with no upgrade function. `address_for` predicts it, so nobody can take it first. `pockets(owner, page, page_size)` lists with pages.
- **Pocket states**: `Empty → Waiting → Accepted → Returned`. `knock(from)` accepts only one payment of exactly the price in the named coin, measured by the real balance change. `open(deal, even_if_flagged)` requires the owner, checks fingerprint and the list, and writes the note once. The note holds: buyer (or "sender unknown"), coin, amount, deal fingerprint, Stellar time it knocked, Stellar time accepted, list version, whether a warning was shown, whether the owner accepted anyway. Stellar's ledger time is the only time used. Notes, paid records and warnings are in persistent storage. A later flag never rewrites an accepted note.
- **Clawback**: if the coin's issuer takes money back, the pocket holds less than its record; `pay` uses the real balance, the page shows "taken back by the coin's issuer", and the note stays unchanged.
- **The list is a made-up test list** run by our own throwaway keepers. Never real people or real wallet addresses. Keepers cannot move money, open pockets or change notes. Green on the page means **"not on this list at this time"** — never "safe" or "clean".
- **Privacy**: the deal text stays off-chain. Only a SHA-256 fingerprint goes on-chain, and it includes a 32-byte random secret so simple deals cannot be guessed. The deal text and secret travel only after `#` in the link (never in a query string, never sent to the server). The browser re-hashes them to check. On-chain, anyone can see the pocket address, owner, buyer (once paid), amounts and times.

---

## 5. Attack table

"Tested locally" means a named Rust contract test passed in `cargo test --workspace` (real output in [`docs/EVIDENCE.md`](docs/EVIDENCE.md)); "on testnet" links are real testnet transactions or a real browser test.

| Attack | Expected result | Real result | Link / test |
|---|---|---|---|
| Flagged buyer pays; owner tries plain Accept | Money waits at the door; plain Accept refused; only refund to buyer | **WORKS ON TESTNET**: plain Accept refused by simulation (`Flagged`, error 4, no tx sent); owner refused; 25 returned; no note | [flag](https://stellar.expert/explorer/testnet/tx/09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e) · [knock](https://stellar.expert/explorer/testnet/tx/6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b) · [back](https://stellar.expert/explorer/testnet/tx/e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94) |
| Owner spends waiting money | Refused | **TESTED LOCALLY**: refused (`WrongState`) | `attack_owner_cannot_spend_waiting_money` |
| Stranger opens, pays or returns | Refused | **TESTED LOCALLY**: refused | `attack_strangers_cannot_open_pay_return_or_back` |
| Sender takes money back after acceptance | Refused | **TESTED LOCALLY**: refused | `attack_sender_cannot_take_money_back_after_acceptance` |
| Deal changed after money knocked | Refused | **TESTED LOCALLY**: refused (`WrongDeal`); **WORKS ON TESTNET** browser: tampered link disables pay and proof shows NO MATCH | `attack_deal_changed_after_money_knocked`; Playwright test 4 |
| Wrong price / wrong coin | Refused | **TESTED LOCALLY**: refused (`NotExactPrice` / `TransferMismatch`) | `attack_wrong_price_and_wrong_coin` |
| Second buyer and second payment | Refused | **TESTED LOCALLY**: refused | `attack_second_buyer_and_second_payment_are_refused` |
| Acceptance repeated for a newer date | Refused | **TESTED LOCALLY**: refused (`WrongState`) | `attack_acceptance_repeated_for_a_newer_date_is_refused` |
| Old list (not confirmed in the last hour) | Refused even when accepting anyway | **TESTED LOCALLY**: refused (`OldList`) | `attack_old_list_is_refused_even_when_accepting_anyway` |
| Broken or strange list | Refused (never green by default) | **TESTED LOCALLY**: refused (`BadList`) | `attack_broken_or_strange_list_is_refused` |
| One keeper acts alone | Refused | **TESTED LOCALLY**: refused | `attack_one_keeper_alone_cannot_change_the_list`, `one_keeper_alone_cannot_flag_or_unflag` |
| Warning expires by itself | Flag clears without renewal | **TESTED LOCALLY**: expired warning no longer flags | `attack_warning_expires_by_itself` |
| Keeper tries to move money, open or change a note | No such power | **TESTED LOCALLY**: no function / refused | `attack_keepers_cannot_move_money_open_or_change_notes` |
| Buyer flagged later | Only that pocket stops; note unchanged; other pocket still pays | **WORKS ON TESTNET**: spend from pocket 1 refused by simulation; note unchanged; pocket 2 accepted and spent 10; rest of pocket 1 returned | [flag](https://stellar.expert/explorer/testnet/tx/f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433) · [return](https://stellar.expert/explorer/testnet/tx/beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60) · [pocket 2 pays](https://stellar.expert/explorer/testnet/tx/8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa) |
| Money pushed around the door | Never counted as buyer's payment; shown unknown | **TESTED LOCALLY**: refused as buyer payment, shown unknown. Judge page step 6 runs it on testnet in Playwright | `attack_money_pushed_around_the_door_is_never_the_buyers_payment`; Playwright test 6 |
| Extra money added above price | Shown unknown, never spent | **TESTED LOCALLY**: shown unknown, not spendable | `attack_extra_money_added_is_shown_unknown_and_never_spent` |
| Unknown money accepted without its label | Refused; note must say "sender unknown" forever | **TESTED LOCALLY**: refused while waiting/after acceptance; unknown accept labelled forever | `attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance` |
| Factory address taken first | Impossible | **TESTED LOCALLY**: factory address check refuses | `attack_factory_address_cannot_be_taken_first` |
| Call back in during a coin transfer | Refused; state saved before money moves | **TESTED LOCALLY**: callback fails | `attack_call_back_in_during_transfer_fails` |
| One pocket frozen by the coin issuer while another pays | Frozen pocket fails cleanly; other pocket pays | **TESTED LOCALLY**: frozen pocket fails, other pays | `attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays` |
| Coin issuer takes money back (waiting pocket / accepted pocket) | Pocket shows less than recorded; `pay` uses real balance; note unchanged | **TESTED LOCALLY**: both cases pass | `attack_coin_issuer_takes_back_from_a_waiting_pocket`, `attack_coin_issuer_takes_back_from_an_accepted_pocket` |
| Zero price / amount edges | Refused | **TESTED LOCALLY**; **WORKS ON TESTNET** browser: New deal form refuses zero price, nothing sent | `constructor_refuses_zero_price`, `amount_edges_are_refused`; Playwright test 5 |
| Code changed later / admin backdoor | No upgrade, no admin | **TESTED LOCALLY**: no upgrade or admin function exists | `no_upgrade_or_admin_function_exists`, `factory_has_no_upgrade_function` |
| Random actions break the books | Money held = recorded + unknown − taken back; no accepted note changes | **TESTED LOCALLY**: 60 rounds × 60 actions = 3,600 random actions pass | `random_actions_keep_the_books_balanced` |

Honest flows tested locally: `honest_pay_accept_spend_part_spend_rest`, `honest_pay_then_refuse_returns_money_only_to_buyer`, `honest_buyer_changes_mind_before_acceptance`, `honest_deal_expires_after_last_day`, plus the flagged-later return and factory flows above. On testnet the Playwright suite (6 tests passed, 4.0 min) also runs: new deal → buyer 1 pays → owner accepts → pockets → spend 10 → return the rest → proof; owner refuses a waiting payment; flagged buyer plain Accept refused + "accept anyway" second step writes a warned note; tampered link refused + proof NO MATCH; zero price refused; and the full six-step Judge page run.

---

## 6. What is real, what is simulated, what it cannot do

**Real (WORKS ON TESTNET, links above):**
- Three Soroban contracts on Stellar testnet: `knock_list`, `knock_factory`, and the `KNOCKUSD` Stellar Asset Contract.
- Real accepted, refused and flagged-later flows with transaction links; refused actions are the contract's real simulation answer — **no transaction was sent and no hash exists**.
- Pages built with Vite and served by the local Node server; Playwright drove testnet transactions through the pages: **6 passed (4.3 min)**, one worker.
- `npm run test:contracts`: 10 list + 30 pocket + 8 factory tests passed. `npm run test:logic`: 14 checks passed.

**Simulated / stand-ins (labelled on screen and here):**
- **SIMULATED — test dollars.** `KNOCKUSD` is our own test token on testnet with a throwaway issuer. No real value. XLM is not supported.
- **SIMULATED — the stolen-money list.** A made-up list with our own throwaway test accounts only. No real people, no real wallet addresses, no real stolen-money data.
- **SIMULATED — throwaway test accounts.** The "use a throwaway test account" buttons and the Judge page are signed by the local server with throwaway testnet keys from the git-ignored `.env`. The screen says so on every such card. These are not real wallets.
- **WRITTEN, not exercised end-to-end:** Freighter wallet path (`@stellar/freighter-api` 6.0.2, `requestAccess` / `signTransaction`). No automated test drove the real extension. The only wallet named in this build is Freighter (testnet); exchange support is not claimed, and not every wallet or exchange can send to a contract address.
- **Not tested on a real phone or iPad** — no `WORKS ON A REAL DEVICE` claim is made. Layout is mobile-first.
- **Reference code** in `reference/` is a local experiment: tested locally only, not audited, never on testnet.

**What KNOCK cannot do:**
- It **cannot know money is stolen before someone reports it**.
- It **cannot stop a freeze**. It does not claim "clean" or "safe" money; green means only "not on this list at this time".
- **No court or exchange has agreed to accept the proof.** This is not legal advice; the proof page says so.
- **Two dishonest people can still write a false deal.**
- It cannot recover money accepted as "sender unknown" (there is no address to return it to).
- It cannot stop a coin's issuer from taking money back (clawback); the page only shows it.
- It is **not audited, not production-ready, and never touches mainnet**.

---

## 7. Similar projects, described fairly

- **Stellar claimable balances** ([docs](https://developers.stellar.org/docs/build/guides/transactions/claimable-balances)) already make money wait: a sender creates a claimable balance, and one transaction can open a trustline, claim, move the money and close the trustline. KNOCK does not replace that; KNOCK adds what they do not have: a warning-list check before acceptance, a dated note written by the contract, and one contract address per payment so a later flag stops only that pocket. And with claimable balances the account that finally keeps the money can still receive direct pushes.
- **Nullius** ([Promazin/Nullius](https://github.com/Promazin/Nullius)) is an attested-identity zero-knowledge sanctions-clearance project for Stellar Soroban: it proves a person or agent is not on OFAC/EU/UN sanctions lists using a client-side proof, with no PII on-chain, and gates tokens/pools/agent wallets. It filters *who is allowed to transact*; KNOCK instead lets a payment wait at a door and records the owner's acceptance of a specific deal, with a test list.
- **CaseFreeze record** ([casefreeze/record](https://github.com/casefreeze/record)) is a public page showing every freeze case for a token: what happened, when, and who decided, with made-up example cases on Stellar testnet. It is a read-only record *after* freezes happen; KNOCK is at payment time, before money mixes into what the owner spends.
- **Icewrit** ([kasbsquall/icewrit](https://github.com/kasbsquall/icewrit)) is a freeze desk for Stellar CAP-77: it rebuilds the exact frozen-ledger-key entry validators voted on from theft transactions and shows the trace for each account. It helps validators decide and verify a freeze; KNOCK is the receiving side where unaccepted money sits alone until the owner says yes.
- Background on the freeze problem: Stellar freeze votes [SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md) and [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md), and a [report on a frozen wallet](https://finance.yahoo.com/markets/crypto/articles/us-court-order-freeze-crypto-005523816.html). KNOCK has no police or exchange partnerships and no legal promises.

---

## 8. How AI tools were used

- **AI agent as lead engineer:** OpenCode running DeepSeek V4.1 Flash built KNOCK from `BUILD_PROMPT.md`: contracts, tests, deploy script, pages, Playwright suite and these docs. The agent ran every command and recorded real outputs in [`docs/EVIDENCE.md`](docs/EVIDENCE.md); nothing here is a fabricated result.
- **Owner:** gave the product idea and rules, said yes to the first testnet deployment and to publishing this repo (`https://github.com/Mrcube3/KNOCK`), and will check the pages on a phone/iPad, record the video and submit. Putting a site online, uploading a video and submitting each need the owner's separate clear yes.
- **Helpers:** `.claude/agents/` holds the four helper role files (contract-engineer, app-engineer, attacker, truth-checker). This session's harness ran no separate subagent runner, so the lead did the four jobs itself in order.
- **In the product itself:** KNOCK uses **no AI** — no AI scoring, no AI features, no token, no chat, no points, no dashboards.

---

## 9. Clean-clone proof

Run on 2026-12-27: cloned the repo into a fresh empty folder, followed only the **Try it** command above (`npm install && npm run deploy && npm start`), using the same throwaway testnet keys (copied into the clone's git-ignored `.env` for that check only, never printed or committed) so the redeploy stayed within the owner's testnet yes.

Real result in the clean clone:
- `npm install` and `npm run deploy` exited 0. `stellar contract build` rebuilt the three WASMs with the same SHA-256 hashes; the deploy script printed `TESTNET DEPLOY COMPLETE` after running the four real flows (new contract IDs in the clone only: list `CBM5RR6Y…SPXZ`, factory `CDW4GTDG…SWXM`, same test dollar `CDQVBPBI…S4AG`).
- `npm start` built the pages and the server answered `GET /api/health` with `{"ok":true,"rpc":"healthy",...}` (latest ledger 6474771); `GET /` served the KNOCK page.
- `npm run test:logic` printed `14 checks passed.`

Full output is recorded in [`docs/EVIDENCE.md`](docs/EVIDENCE.md) (section "Final re-checks").

## 10. Licence

MIT — see [`LICENSE`](LICENSE).

## Files that keep this project honest

- [`docs/STATUS.md`](docs/STATUS.md) — gate board, what works, what is blocked.
- [`docs/EVIDENCE.md`](docs/EVIDENCE.md) — every claim with status word, command/link and date.
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — why each choice was made.
- [`docs/LATER.md`](docs/LATER.md) — ideas not built.
- [`docs/SUBMISSION.md`](docs/SUBMISSION.md) — draft text for the hackathon form (owner submits).
- [`docs/VIDEO.md`](docs/VIDEO.md) — 2-minute video script using only things that really work.
- `CLAUDE.md` — short session rules.
