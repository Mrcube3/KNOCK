# KNOCK: a wallet with a door

**Money waits at the door until you say yes, and each payment you accept gets its own pocket, so one bad payment cannot stop all your money.**

![Same stolen money, two shops: the ordinary shop can spend 0 of 1500, the KNOCK shop 1000 of 1500](docs/two-shops.gif)

> Stellar **testnet** only, with test coins and a made-up warning list. No real money. Not audited.

## The problem

In crypto, anyone can usually send you money. If it was stolen, your wallet can be frozen even if you did nothing wrong. All your money sits in one place, so one bad payment can stop everything. Later, it is hard to show what you sold and what you knew.

- In one US case, notices went to [27,304 wallet addresses](https://finance.yahoo.com/markets/crypto/articles/us-court-order-freeze-crypto-005523816.html).
- Nigerians who sell crypto to strangers know the same problem at the bank: a buyer pays with stolen money, and [the seller's account is frozen](https://techcabal.com/2025/03/03/how-p2p-traders-navigate-daily-scams-fraud-and-frozen-accounts/). KNOCK does not control bank accounts, but its dated note could help a seller explain a sale.

## The solution

1. Money **knocks** and waits outside. It is not yours yet.
2. You see who is knocking and whether they are on the warning list. You accept or refuse. Refused money can only go back to its sender.
3. Accepted money goes into its own **pocket**: a small Stellar contract with its own address and a **note dated by Stellar**.
4. If trouble comes later, one pocket stops. The others still pay.

It is for people who sell to strangers, freelancers and small shops paid in digital dollars, and companies that need clean records. KNOCK is for refusing bad money, never for hiding it: no mixing, no hidden senders.

### Example

Tunde sells $500 of crypto to a stranger who pays in digital dollars. This is a made-up example.

1. He sends a KNOCK link with the price and what he is selling.
2. The buyer pays. The $500 waits at the door.
3. Tunde sees that the buyer is not on the list, and accepts. The $500 is now his, in its own pocket.
4. A week later, the buyer is called a thief. Only that pocket stops. Tunde's other money still works.
5. He opens the note for that one payment. It shows that the buyer was not on the list when he accepted, and his proof link shows what he sold.

## Why Stellar, why now

- **Each payment is its own contract.** On Stellar a pocket costs about 0.14 test XLM to create.
- **Freezing is real here.** In 2026 Stellar's validators voted twice to freeze accounts ([SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md), [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md)).
- **Protocol 30 gives one contract a very large number of deposit addresses.** They show who paid, but the money still arrives in one place. KNOCK keeps each payment's money apart.
- **Protocol 28 lets an owner update code that many contracts share.** A pocket's code is fixed, and the page checks it before you pay.

KNOCK does not use the Protocol 28 and 30 features. It is designed around them.

## How to run

You need [Node.js](https://nodejs.org) 22.18 or newer. No Rust, no wallet.

```bash
git clone https://github.com/Mrcube3/KNOCK.git && cd KNOCK
npm install && npm run demo
```

This took about 5 minutes on a clean copy, mostly waiting for testnet. Then open **http://127.0.0.1:8787**.

The command creates throwaway testnet keys in a git-ignored `.env`, funds them with free test XLM, puts the built contracts from [`contracts/wasm`](contracts/wasm) on testnet, and starts the pages. If it stops early, or testnet was reset, run it again. To start the pages again later, use `npm start`.

To compile the contracts yourself, install Rust with the `wasm32v1-none` target and Stellar CLI 30.x, then run `npm run deploy:build && npm start`.

**Settings (all optional).** `PORT` and `HOST` choose where the pages run, `SHOPS_READY` how many two-shops runs are prepared, and `LIMIT_SCALE` raises the visitor limits for testing. Keys are listed in [`.env.example`](.env.example). To put it online, see [`docs/HOSTING.md`](docs/HOSTING.md).

## What to press

1. **Send stolen money to both** on the first page. One press, about 15 seconds.
2. **Open a fake link.** A thief's copy of a deal page. Paying is off.
3. **Try to break it.** Six buttons: be the thief, get refused, then flag a buyer later and watch one pocket stop. Each refused attack is on Stellar as a failed transaction, with the reason.
4. **New deal,** to play a whole sale by hand with your own test accounts.

## Is this link really KNOCK?

A link is easy to copy. We built a fake pocket that answers every question exactly like a real one, but sends the money to the thief. So before you can pay, the page asks Stellar's own public server which code runs at that address and compares it with KNOCK's fixed code. The KNOCK server makes the same check, with the list and the coin. If a check fails or cannot be made, paying is off.

The check proves the code, not the person. The page also shows the seller's address, so you can compare it with the one your seller gives you.

## On Stellar testnet

| Thing | Contract ID | Explorer |
|---|---|---|
| Stolen-money list (`knock_list`) — three keepers, 2-of-3 to flag/unflag | `CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K` | [open](https://stellar.expert/explorer/testnet/contract/CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K) |
| Factory (`knock_factory`) — one pocket per deal, deterministic address | `CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO` | [open](https://stellar.expert/explorer/testnet/contract/CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO) |
| Test dollar Stellar Asset Contract (`KNOCKUSD`, 7 decimals, throwaway issuer `GB35GFURRLUV7SCSBB2KES2ZUAOXT3KVYQ47CJ22UV3TARRBVOOFAZMT`) | `CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG` | [open](https://stellar.expert/explorer/testnet/contract/CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG) |
| Demo coin (`DEMOUSD`) — we play its company, which can freeze | `CACRQ2OOJU7PGHMQRI7W7VBG2CEZXIXDG7PDESQUC4HVV7Y4QD3NVTVW` | [open](https://stellar.expert/explorer/testnet/contract/CACRQ2OOJU7PGHMQRI7W7VBG2CEZXIXDG7PDESQUC4HVV7Y4QD3NVTVW) |
| **Fake** pocket, for the demo | `CAZHWNV6QP35OZWEUBMAAKSCZGGZA7TQGKTKRNX4TQ3PYAON5TPEC52I` | [open](https://stellar.expert/explorer/testnet/contract/CAZHWNV6QP35OZWEUBMAAKSCZGGZA7TQGKTKRNX4TQ3PYAON5TPEC52I) |

Every pocket runs the code with hash `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da`.

**Two shops, one recorded run:** the ordinary shop [is frozen](https://stellar.expert/explorer/testnet/tx/cedc858c7f08bde94fa930c5066825ccf5251c6d533de7d4f0bc4ccec0366a8d) and [cannot pay](https://stellar.expert/explorer/testnet/tx/11d1a6a7dbd4935b238f9018ca25e576a46e180f90b93d71aff1facceeabfa81). In the KNOCK shop [one pocket is frozen](https://stellar.expert/explorer/testnet/tx/8e1a67a1b5c2684c28f3357b2fefaa89272de3ab8a1a712ef35e1ffe6a264e0e) and [cannot pay](https://stellar.expert/explorer/testnet/tx/4adcdd2aaffd13436bc08ac1cd6b057249b53f785436dfd5e8475974034e4803), while [pocket 1](https://stellar.expert/explorer/testnet/tx/782921a0dd11215121735d694e304f7188409b1b3a3aa120fc38727f7fc50949) and [pocket 2](https://stellar.expert/explorer/testnet/tx/c7705cf270ce78104eb8853fbaa6c4c02f988034841ae060716c0ebbc21a3613) still pay.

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

**What one pocket costs on testnet** (real `fee_charged` from Horizon testnet, 1 XLM = 10,000,000 stroops): create one pocket **0.1409658 XLM**; buyer knocks **0.0161221 XLM**; owner accepts **0.0492159 XLM**; owner spends **0.0009183 XLM**; owner refuses (`back`) **0.0008334 XLM**; deploy list **0.0519502 XLM**; deploy factory **0.0319915 XLM**. Test XLM came from Friendbot and has no real value.

## How it works

| Action | What happens |
|---|---|
| **Knock** | The buyer pays the exact price. The money waits |
| **Open** | The owner says yes. The contract checks the list and the deal, then writes the note |
| **Back** | Before the yes, the money can return, only to the buyer |
| **Pay** | The owner spends from that pocket. If the buyer was flagged later, it stops |
| **Return** | The owner can still send accepted money back to the buyer |

- **Factory.** Makes every pocket from one fixed code, at an address nobody else can take first.
- **Pocket.** Has no upgrade function and no admin. The note is written once. Stellar's time is the only clock.
- **Warning list.** Three keepers, two must agree. Warnings end by themselves. If nobody confirmed the list in the last hour, accepting is refused.
- **Privacy.** The deal text is not on Stellar, only a fingerprint with a random secret. Sender, amount and time are public.

More: [`docs/DECISIONS.md`](docs/DECISIONS.md), [`SECURITY.md`](SECURITY.md), and [`docs/USE_KNOCK.md`](docs/USE_KNOCK.md) for using KNOCK in another wallet or shop.

## Attacks we tested

Names in `code` are contract tests in [`contracts/`](contracts). Links are testnet transactions.

| Attack | Expected result | Real result | Link / test |
|---|---|---|---|
| Flagged buyer pays; owner tries plain Accept | Money waits at the door; plain Accept refused; only refund to buyer | On testnet: plain Accept refused by simulation (`Flagged`, error 4, no tx sent); owner refused; 25 returned; no note | [flag](https://stellar.expert/explorer/testnet/tx/09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e) · [knock](https://stellar.expert/explorer/testnet/tx/6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b) · [back](https://stellar.expert/explorer/testnet/tx/e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94) |
| Owner spends waiting money | Refused | refused (`WrongState`) | `attack_owner_cannot_spend_waiting_money` |
| Stranger opens, pays or returns | Refused | refused | `attack_strangers_cannot_open_pay_return_or_back` |
| Sender takes money back after acceptance | Refused | refused | `attack_sender_cannot_take_money_back_after_acceptance` |
| Deal changed after money knocked | Refused | refused (`WrongDeal`); on testnet in the browser: tampered link disables pay and proof shows NO MATCH | `attack_deal_changed_after_money_knocked`; browser test |
| Wrong price / wrong coin | Refused | refused (`NotExactPrice` / `TransferMismatch`) | `attack_wrong_price_and_wrong_coin` |
| Second buyer and second payment | Refused | refused | `attack_second_buyer_and_second_payment_are_refused` |
| Acceptance repeated for a newer date | Refused | refused (`WrongState`) | `attack_acceptance_repeated_for_a_newer_date_is_refused` |
| Old list (not confirmed in the last hour) | Refused even when accepting anyway | refused (`OldList`) | `attack_old_list_is_refused_even_when_accepting_anyway` |
| Broken or strange list | Refused (never green by default) | refused (`BadList`) | `attack_broken_or_strange_list_is_refused` |
| One keeper acts alone | Refused | refused | `attack_one_keeper_alone_cannot_change_the_list`, `one_keeper_alone_cannot_flag_or_unflag` |
| Warning expires by itself | Flag clears without renewal | expired warning no longer flags | `attack_warning_expires_by_itself` |
| Keeper tries to move money, open or change a note | No such power | no function / refused | `attack_keepers_cannot_move_money_open_or_change_notes` |
| Buyer flagged later | Only that pocket stops; note unchanged; other pocket still pays | On testnet: spend from pocket 1 refused by simulation; note unchanged; pocket 2 accepted and spent 10; rest of pocket 1 returned | [flag](https://stellar.expert/explorer/testnet/tx/f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433) · [return](https://stellar.expert/explorer/testnet/tx/beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60) · [pocket 2 pays](https://stellar.expert/explorer/testnet/tx/8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa) |
| Money pushed around the door | Never counted as buyer's payment; shown unknown | refused as buyer payment, shown unknown. Judge page step 6 runs it on testnet in the browser tests | `attack_money_pushed_around_the_door_is_never_the_buyers_payment`; browser test |
| Extra money added above price | Shown unknown, never spent | shown unknown, not spendable | `attack_extra_money_added_is_shown_unknown_and_never_spent` |
| Unknown money accepted without its label | Refused; note must say "sender unknown" forever | refused while waiting/after acceptance; unknown accept labelled forever | `attack_unknown_money_cannot_be_accepted_while_waiting_or_after_acceptance` |
| Factory address taken first | Impossible | factory address check refuses | `attack_factory_address_cannot_be_taken_first` |
| Call back in during a coin transfer | Refused; state saved before money moves | callback fails | `attack_call_back_in_during_transfer_fails` |
| One pocket frozen by the coin issuer while another pays | Frozen pocket fails cleanly; other pocket pays | frozen pocket fails, other pays | `attack_one_pocket_frozen_by_the_coin_issuer_another_still_pays` |
| Coin issuer takes money back (waiting pocket / accepted pocket) | Pocket shows less than recorded; `pay` uses real balance; note unchanged | both cases pass | `attack_coin_issuer_takes_back_from_a_waiting_pocket`, `attack_coin_issuer_takes_back_from_an_accepted_pocket` |
| Zero price / amount edges | Refused | Refused locally; on testnet in the browser: New deal form refuses zero price, nothing sent | `constructor_refuses_zero_price`, `amount_edges_are_refused`; browser test |
| Code changed later / admin backdoor | No upgrade, no admin | no upgrade or admin function exists | `no_upgrade_or_admin_function_exists`, `factory_has_no_upgrade_function` |
| Random actions break the books | Money held = recorded + unknown − taken back; no accepted note changes | 60 rounds × 60 actions = 3,600 random actions pass | `random_actions_keep_the_books_balanced` |
| Fake pocket that copies a real one | Refused before paying, even if the KNOCK server is wrong | refused by the page and by the server on testnet | [`fake-link.spec.ts`](app/tests/fake-link.spec.ts), [`pocket-check.test.mjs`](scripts/pocket-check.test.mjs) |

```bash
npm run test:logic                # links, fingerprints, retries and the pocket check
npx playwright install chromium   # once, before the browser tests
npm run test:e2e                  # browser tests on testnet, about 4 minutes
npm run test:contracts            # 48 contract tests (needs Rust)
```

Results are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

## What is real, what is simulated, what it cannot do

**Real:** the contracts, the payments, the freezes and the refusals, all on Stellar testnet.

**Simulated, and labelled on screen:** the warning list and its keepers, both test coins and the company that freezes one of them, the one-press test accounts, and the fake pocket. All of them are ours.

**Not tested yet:** the real Freighter wallet, and a physical phone or tablet.

**What it cannot do**
- It cannot know that money is stolen before somebody reports it.
- It cannot stop a court, exchange or coin company from freezing funds. They could also freeze all of one owner's pockets.
- No court or exchange has agreed to accept the proof. It helps to explain. It is not legal advice.
- Two dishonest people can write a false deal. The note shows when it was written, not that it is true.
- Green means "not on this list at this time". It never means clean.
- Anyone with the link can pay first. The seller can send that money back and make a new link in two presses.
- If a coin's company takes money back from a pocket and a stranger then pushes money in, the contract cannot tell the two apart.
- One owner's list has room for roughly 1,600 pockets.

## Similar projects

- **Stellar claimable balances** ([docs](https://developers.stellar.org/docs/build/guides/transactions/claimable-balances)) already make money wait: a sender creates a claimable balance, and one transaction can open a trustline, claim, move the money and close the trustline. KNOCK does not replace that; KNOCK adds what they do not have: a warning-list check before acceptance, a dated note written by the contract, and one contract address per payment so a later flag stops only that pocket. And with claimable balances the account that finally keeps the money can still receive direct pushes.
- **Nullius** ([Promazin/Nullius](https://github.com/Promazin/Nullius)) is an attested-identity zero-knowledge sanctions-clearance project for Stellar Soroban: it proves a person is not on OFAC/EU/UN sanctions lists using a client-side proof, with no PII on-chain, and gates tokens, pools and wallets. It filters *who is allowed to transact*; KNOCK instead lets a payment wait at a door and records the owner's acceptance of a specific deal, with a test list.
- **CaseFreeze record** ([casefreeze/record](https://github.com/casefreeze/record)) is a public page showing every freeze case for a token: what happened, when, and who decided, with made-up example cases on Stellar testnet. It is a read-only record *after* freezes happen; KNOCK is at payment time, before money mixes into what the owner spends.
- **Icewrit** ([kasbsquall/icewrit](https://github.com/kasbsquall/icewrit)) is a freeze desk for Stellar CAP-77: it rebuilds the exact frozen-ledger-key entry validators voted on from theft transactions and shows the trace for each account. It helps validators decide and verify a freeze; KNOCK is the receiving side where unaccepted money sits alone until the owner says yes.
- **Merkle Science** ([merklescience/stellar-security-sdk](https://github.com/merklescience/stellar-security-sdk)) gives Stellar wallets and apps risk scores from its own data, for recipients, transactions and incoming deposits. It has real risk data, which KNOCK does not. KNOCK adds what happens around the check: money waits until the owner decides, and each accepted payment gets a dated note and its own address.

## How AI was used

AI coding assistants helped write, test and review the code and the documents. The idea, the rules and the decisions are the owner's. KNOCK itself has no AI in it.

## Licence

[MIT](LICENSE). Fonts: Inter and Instrument Sans, SIL Open Font License 1.1 (`app/public/fonts/`).
