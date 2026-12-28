# KNOCK: a wallet with a door

**Money waits at the door until you say yes, so nobody can drop stolen money into the money you spend.**

> Stellar **testnet** only, with our own labelled test dollars (`KNOCKUSD`) and a made-up warning list. No real money. Not audited.

## The problem

In crypto, anyone can usually send you money. If it was stolen, your wallet can be frozen even if you did nothing wrong, and later you cannot easily show what you sold or what you knew. In one US case, notices went to [27,304 wallet addresses](https://finance.yahoo.com/markets/crypto/articles/us-court-order-freeze-crypto-005523816.html). Stellar validators voted on account freezes twice in 2026 ([SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md), [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md)).

Nigerians who sell crypto to strangers know the same problem at the bank: a buyer pays with stolen money, and [the seller's account is frozen](https://techcabal.com/2025/03/03/how-p2p-traders-navigate-daily-scams-fraud-and-frozen-accounts/). KNOCK does not control bank accounts, but its dated note could help a seller explain a sale.

## The solution

Every deal gets its own small Stellar contract, a **pocket**, at its own address.

1. The buyer pays the exact price. The money waits at the door and is not the owner's yet.
2. The owner checks the warning list, then accepts or refuses. Refused money can only go back to the buyer.
3. Accepting writes a **note dated by Stellar**: who paid, how much, for which deal, and whether a warning was shown.
4. If that buyer is flagged later, only that one pocket stops. Every other pocket still pays.

It is for people who sell to strangers, freelancers and shops paid in digital dollars, and companies that need clean records.

KNOCK is for refusing bad money, never for hiding it: no mixing, no hidden senders.

### Example

Tunde sells $500 of crypto to a stranger who pays in digital dollars. This is a made-up example.

1. He sends a KNOCK link with the price and what he is selling.
2. The buyer pays. The $500 waits at the door.
3. Tunde sees that the buyer is not on the list, and accepts. The $500 is now his, in its own pocket.
4. A week later, the buyer is called a thief. Only that pocket stops. Tunde's other money still works.
5. He opens the note for that one payment. It shows that the buyer was not on the list when he accepted, and his proof link shows what he sold.

## Try it

You need Node 22.18 or newer, Rust with the `wasm32v1-none` target, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.x and an internet connection.

```bash
git clone https://github.com/Mrcube3/KNOCK.git && cd KNOCK
npm install && npm run deploy && npm start
```

The first setup can take around 8 minutes, mostly compiling the contracts and waiting for testnet. Then open **http://127.0.0.1:8787**.

`npm run deploy` builds the contracts, creates throwaway testnet keys in a git-ignored `.env`, funds them with free test XLM, deploys everything to testnet and runs the example payments. If it stops early, or testnet has been reset, run it again.

## What to press

Open **Try to break it** in the top bar and press **Start the run** (about 40 seconds). Then press the six buttons in order (about 1.6 minutes):

| Step | What you see |
|---|---|
| 1. Test thief pays pocket C | A flagged buyer pays. The money only waits at the door |
| 2. Owner tries Accept, then refuses | The contract refuses with `Flagged`. The money goes back to the thief, with no note |
| 3. Buyer 1 pays A, owner accepts | The dated note is written |
| 4. Flag buyer 1, try A, spend from B | Pocket A stops and its note does not change. Pocket B still pays |
| 5. Return the rest of pocket A | The owner can always send money back to its sender, even while flagged |
| 6. Push 30 to C, accept unknown money | Money pushed around the door is labelled **sender unknown** forever |

Then open any **proof** link. The page checks three things by itself:

1. The deal text matches the fingerprint fixed in the contract.
2. The dated note matches the pocket.
3. The transaction succeeded **and belongs to this pocket**. A real transaction from another pocket is rejected.

To play a full deal by hand, start at **New deal** and follow the buyer and owner links it gives you. The list counts as old one hour after its last confirmation, and accepting is then refused. Press **Confirm the list as test keeper** on that page to continue.

## On Stellar testnet

| Thing | Contract ID | Explorer |
|---|---|---|
| Stolen-money list (`knock_list`) — three keepers, 2-of-3 to flag/unflag | `CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K` | [open](https://stellar.expert/explorer/testnet/contract/CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K) |
| Factory (`knock_factory`) — one pocket per deal, deterministic address | `CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO` | [open](https://stellar.expert/explorer/testnet/contract/CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO) |
| Test dollar Stellar Asset Contract (`KNOCKUSD`, 7 decimals, throwaway issuer `GB35GFURRLUV7SCSBB2KES2ZUAOXT3KVYQ47CJ22UV3TARRBVOOFAZMT`) | `CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG` | [open](https://stellar.expert/explorer/testnet/contract/CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG) |

WASM builds (hash of the built file = hash uploaded on chain): `knock_pocket` 15,261 bytes `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da`; `knock_list` 4,931 bytes `9358947ec160e50c95cf0ec92d09685029184ddd71980ba40e92cad3138420c9`; `knock_factory` 4,138 bytes `7b4c53d0b7baf632226c51e7da154a5831acbe594b17cc9c296ee3026a461830`.

Deploy transactions: [upload pocket wasm](https://stellar.expert/explorer/testnet/tx/88d38d6037a0c5e897246cb6e48cc211d9d0347f14aed0871b5462b6a63d2d77) · [upload list wasm](https://stellar.expert/explorer/testnet/tx/2caebe4d9c7e1e096983b258003a848f4aa51735a7dbd8284fdb248b5a66139a) · [upload factory wasm](https://stellar.expert/explorer/testnet/tx/7ffaf36d43653a7d6110caaefbb7b2b27af7c4aa3c8135e543f4931e53fc4e1d) · [deploy list](https://stellar.expert/explorer/testnet/tx/cfc1bab2a1920f7960e96fc9ecf0d9691bc1a63fdff41bbfac030cc928d2d05e) · [deploy factory](https://stellar.expert/explorer/testnet/tx/8067efda07f6c89f46d19591dadb87297b40f4f2a95e92689b742b7c095ee770).

<details>
<summary>Example payments, with transaction links</summary>

#### Accepted payment — deal 1 ("one used bicycle", 25 test dollars)

Pocket `CC5LY4T3YKEJN4JS6KVAO5M36U6YU3I7MJOZXAMDUFMGN7YOV2S2PP6K`, deal fingerprint `a4c9162d1da78d456f155396a3e487e7e77bd3d708d0e293a9dddf835ca35b8c`.

| Step | Transaction |
|---|---|
| Create pocket | [bc17f615…a01](https://stellar.expert/explorer/testnet/tx/bc17f6156d30e60c0c92f3137abeb0a57a6f9356ced353f340831091fbd8aa01) |
| Buyer 1 knocks (pays 25) | [49ae4e1d…875](https://stellar.expert/explorer/testnet/tx/49ae4e1d506a27512ae40fed8588cb0120981b620fd8515f3c60eac210a06875) |
| Owner accepts (writes dated note) | [147ad57f…4b7](https://stellar.expert/explorer/testnet/tx/147ad57f4dd86afc6dafb61b3321c4a8a1aeeeda12148aca387e2588fbc614b7) |
| Owner spends 10 to test merchant | [4dca3a3c…499](https://stellar.expert/explorer/testnet/tx/4dca3a3c6674e31eaba50eacea9a1d893c7d1dfb1e00a8813b7893a8e05ae499) |

After that accepted flow the deploy script read back: state Accepted, 15 test dollars left recorded for the buyer, 10 spent. (A later flagged-later step returns the remaining 15 to buyer 1.)

#### Refused payment — deal 3 (flagged thief, 25 test dollars)

Pocket `CAJFOICFYILRFL237QEH4BLM7JU4DE7HXDWCVYY23372RYBEXPPZB6GK`, fingerprint `df4bdbf02ca34192e693dff2ab37cf19562d27be051a439ee229e2d9346a613b`.

| Step | Transaction / result |
|---|---|
| Two keepers flag the test thief | [09378d8d…81e](https://stellar.expert/explorer/testnet/tx/09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e) |
| Create pocket | [897d1c3a…fe3](https://stellar.expert/explorer/testnet/tx/897d1c3a96f21a5b7fb489b2cc592bd8e3e9b74436c438b0f7f3b5c343e7efe3) |
| Flagged thief knocks (money waits at the door) | [6cae1a28…d0b](https://stellar.expert/explorer/testnet/tx/6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b) |
| Owner tries a **plain Accept** | **Refused by simulation only:** `Flagged (pocket contract error 4)` — nothing was sent, no transaction hash exists |
| Owner refuses (`back`); 25 returns to the thief, no note | [e4f1f614…c94](https://stellar.expert/explorer/testnet/tx/e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94) |

Read back after the flow: state Returned, real balance 0, recorded left 0, note `null`.

#### Flagged later — pocket 1 stops, pocket 2 still pays

Buyer 1 is flagged **after** pocket 1 was accepted:
- Two keepers flag buyer 1: [f21c778d…433](https://stellar.expert/explorer/testnet/tx/f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433)
- Owner tries to spend 1 from pocket 1: **refused by simulation only** — `Flagged (pocket contract error 4)`, no transaction, no hash. Pocket 1's note was compared before and after flagging and is identical.
- Owner returns the remaining 15 to buyer 1 (works while flagged, note unchanged): [beb8f3ac…9a60](https://stellar.expert/explorer/testnet/tx/beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60)

Pocket 2 — deal 2 ("two hours of tutoring", buyer 2, pocket `CCG2UHP33EOWLYLAH7ZADOUZ4IYI5I4ULHULW6GRAJQTSDQQ5OKRQ7MA`):
- [Create](https://stellar.expert/explorer/testnet/tx/65be33e2747f4ecc778592b2ee2db6d104b0cd9af601cf23face8d84f2bb1d29) · [Buyer 2 knocks](https://stellar.expert/explorer/testnet/tx/c4d470f4b9744ce39b4365a8775cd1b63d6d8dabf24599a620ab063f54dbc725) · [Owner accepts](https://stellar.expert/explorer/testnet/tx/c9be58aa7976916def942cb2fa729bfd7198ef669636ca1930f14dc5752b6298) · [Owner spends 10 to test merchant](https://stellar.expert/explorer/testnet/tx/8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa) — 15 left.

</details>

All 19 transactions in [`deployments/testnet.json`](deployments/testnet.json) were checked on Horizon and succeeded.

**What one pocket costs on testnet** (real `fee_charged` from Horizon testnet, 1 XLM = 10,000,000 stroops): create one pocket **0.1409658 XLM**; buyer knocks **0.0161221 XLM**; owner accepts **0.0492159 XLM**; owner spends **0.0009183 XLM**; owner refuses (`back`) **0.0008334 XLM**; deploy list **0.0519502 XLM**; deploy factory **0.0319915 XLM**. Test XLM came from Friendbot and has no real value.

## How it works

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

- **Factory.** `create` needs the owner's approval and deploys a pocket at an address derived from the owner and a salt, so nobody can take it first. Every pocket uses one fixed code hash and has no upgrade function.
- **Pocket.** `knock`, `open`, `back`, `pay`, `return_to_sender`, `accept_unknown`, `note`. The note is written once and never changes. Stellar's ledger time is the only clock.
- **Warning list.** Three keepers, and two must agree to add or remove a warning. Warnings end by themselves. If the list was not confirmed in the last hour, accepting is refused. Keepers cannot move money, open pockets or change notes.
- **Privacy.** The deal text stays off-chain. Its fingerprint includes a 32-byte random secret, and both travel only after `#` in the link, which browsers do not send to the server. Sender, amount and time are public.

Design choices are explained in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Attacks we tested

Names in `code` are contract tests in [`contracts/`](contracts). Links are testnet transactions.

| Attack | Expected result | Real result | Link / test |
|---|---|---|---|
| Flagged buyer pays; owner tries plain Accept | Money waits at the door; plain Accept refused; only refund to buyer | On testnet: plain Accept refused by simulation (`Flagged`, error 4, no tx sent); owner refused; 25 returned; no note | [flag](https://stellar.expert/explorer/testnet/tx/09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e) · [knock](https://stellar.expert/explorer/testnet/tx/6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b) · [back](https://stellar.expert/explorer/testnet/tx/e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94) |
| Owner spends waiting money | Refused | refused (`WrongState`) | `attack_owner_cannot_spend_waiting_money` |
| Stranger opens, pays or returns | Refused | refused | `attack_strangers_cannot_open_pay_return_or_back` |
| Sender takes money back after acceptance | Refused | refused | `attack_sender_cannot_take_money_back_after_acceptance` |
| Deal changed after money knocked | Refused | refused (`WrongDeal`); on testnet in the browser: tampered link disables pay and proof shows NO MATCH | `attack_deal_changed_after_money_knocked`; Playwright test 4 |
| Wrong price / wrong coin | Refused | refused (`NotExactPrice` / `TransferMismatch`) | `attack_wrong_price_and_wrong_coin` |
| Second buyer and second payment | Refused | refused | `attack_second_buyer_and_second_payment_are_refused` |
| Acceptance repeated for a newer date | Refused | refused (`WrongState`) | `attack_acceptance_repeated_for_a_newer_date_is_refused` |
| Old list (not confirmed in the last hour) | Refused even when accepting anyway | refused (`OldList`) | `attack_old_list_is_refused_even_when_accepting_anyway` |
| Broken or strange list | Refused (never green by default) | refused (`BadList`) | `attack_broken_or_strange_list_is_refused` |
| One keeper acts alone | Refused | refused | `attack_one_keeper_alone_cannot_change_the_list`, `one_keeper_alone_cannot_flag_or_unflag` |
| Warning expires by itself | Flag clears without renewal | expired warning no longer flags | `attack_warning_expires_by_itself` |
| Keeper tries to move money, open or change a note | No such power | no function / refused | `attack_keepers_cannot_move_money_open_or_change_notes` |
| Buyer flagged later | Only that pocket stops; note unchanged; other pocket still pays | On testnet: spend from pocket 1 refused by simulation; note unchanged; pocket 2 accepted and spent 10; rest of pocket 1 returned | [flag](https://stellar.expert/explorer/testnet/tx/f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433) · [return](https://stellar.expert/explorer/testnet/tx/beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60) · [pocket 2 pays](https://stellar.expert/explorer/testnet/tx/8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa) |
| Money pushed around the door | Never counted as buyer's payment; shown unknown | refused as buyer payment, shown unknown. Judge page step 6 runs it on testnet in Playwright | `attack_money_pushed_around_the_door_is_never_the_buyers_payment`; Playwright test 6 |
| Extra money added above price | Shown unknown, never spent | shown unknown, not spendable | `attack_extra_money_added_is_shown_unknown_and_never_spent` |
| Unknown money accepted without its label | Refused; note must say "sender unknown" forever | refused while waiting/after acceptance; unknown accept labelled forever | `attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance` |
| Factory address taken first | Impossible | factory address check refuses | `attack_factory_address_cannot_be_taken_first` |
| Call back in during a coin transfer | Refused; state saved before money moves | callback fails | `attack_call_back_in_during_transfer_fails` |
| One pocket frozen by the coin issuer while another pays | Frozen pocket fails cleanly; other pocket pays | frozen pocket fails, other pays | `attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays` |
| Coin issuer takes money back (waiting pocket / accepted pocket) | Pocket shows less than recorded; `pay` uses real balance; note unchanged | both cases pass | `attack_coin_issuer_takes_back_from_a_waiting_pocket`, `attack_coin_issuer_takes_back_from_an_accepted_pocket` |
| Zero price / amount edges | Refused | Refused locally; on testnet in the browser: New deal form refuses zero price, nothing sent | `constructor_refuses_zero_price`, `amount_edges_are_refused`; Playwright test 5 |
| Code changed later / admin backdoor | No upgrade, no admin | no upgrade or admin function exists | `no_upgrade_or_admin_function_exists`, `factory_has_no_upgrade_function` |
| Random actions break the books | Money held = recorded + unknown − taken back; no accepted note changes | 60 rounds × 60 actions = 3,600 random actions pass | `random_actions_keep_the_books_balanced` |

## Run the tests

```bash
npm run test:contracts            # 48 contract tests, about 2 minutes after the first build
npm run test:logic                # 16 checks on hashing, deal links and safe retries
npx playwright install chromium   # once, before the browser tests
npm run test:e2e                  # 8 browser tests on testnet, about 6 minutes
```

The browser tests need `npm run deploy` first, and nothing else using port 8787. Set `PORT` to use another port. Recorded results are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

## What is real, what is simulated, what it cannot do

**Real:** the three contracts, every payment and every transaction link, all on Stellar testnet. A refused action is the contract's own simulated answer: nothing is sent, so there is no transaction to link.

**Simulated, and labelled on screen:**
- Test dollars are our own token and have no value.
- The warning list is made up and only holds our own test accounts.
- The one-press test accounts, and the test keeper, are signed by the local server.

**Not tested yet:** the Freighter wallet buttons have not been run with the real extension, and the pages have not been checked on a physical phone or tablet.

**What it cannot do:**
- It cannot know money is stolen before someone reports it, and it cannot stop a freeze.
- No court or exchange has agreed to accept the proof. This is not legal advice.
- Two dishonest people can still write a false deal.
- Green means "not on this list at this time". It never means safe or clean.
- Money accepted as "sender unknown" cannot be returned, because no sender is recorded.
- A coin's issuer can take money back (clawback). If a stranger then pushes money into that same pocket, the contract cannot tell the two apart, and the owner can spend it, up to what the record says is left.
- One owner's list of pockets has room for roughly 1,600 pockets.

## Compared with similar tools

- **Stellar claimable balances** ([docs](https://developers.stellar.org/docs/build/guides/transactions/claimable-balances)) already make money wait: a sender creates a claimable balance, and one transaction can open a trustline, claim, move the money and close the trustline. KNOCK does not replace that; KNOCK adds what they do not have: a warning-list check before acceptance, a dated note written by the contract, and one contract address per payment so a later flag stops only that pocket. And with claimable balances the account that finally keeps the money can still receive direct pushes.
- **Nullius** ([Promazin/Nullius](https://github.com/Promazin/Nullius)) is an attested-identity zero-knowledge sanctions-clearance project for Stellar Soroban: it proves a person is not on OFAC/EU/UN sanctions lists using a client-side proof, with no PII on-chain, and gates tokens, pools and wallets. It filters *who is allowed to transact*; KNOCK instead lets a payment wait at a door and records the owner's acceptance of a specific deal, with a test list.
- **CaseFreeze record** ([casefreeze/record](https://github.com/casefreeze/record)) is a public page showing every freeze case for a token: what happened, when, and who decided, with made-up example cases on Stellar testnet. It is a read-only record *after* freezes happen; KNOCK is at payment time, before money mixes into what the owner spends.
- **Icewrit** ([kasbsquall/icewrit](https://github.com/kasbsquall/icewrit)) is a freeze desk for Stellar CAP-77: it rebuilds the exact frozen-ledger-key entry validators voted on from theft transactions and shows the trace for each account. It helps validators decide and verify a freeze; KNOCK is the receiving side where unaccepted money sits alone until the owner says yes.
- **Merkle Science** ([merklescience/stellar-security-sdk](https://github.com/merklescience/stellar-security-sdk)) gives Stellar wallets and apps risk scores from its own data, for recipients, transactions and incoming deposits. It has real risk data, which KNOCK does not. KNOCK adds what happens around the check: money waits until the owner decides, and each accepted payment gets a dated note and its own address.

## Licence

[MIT](LICENSE). Fonts: Inter and Instrument Sans, SIL Open Font License 1.1 (`app/public/fonts/`).
