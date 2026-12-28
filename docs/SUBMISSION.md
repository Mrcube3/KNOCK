# Submission text

## Project name

KNOCK — a wallet with a door

## One line

Money waits at the door until you say yes, so nobody can drop stolen money into the money you spend.

## Track / hackathon

Stellar Hacks: Full Orbit (DoraHacks), closes Tuesday 29 December 2026, 20:00 UTC (9pm Lagos). Built 27 and 28 December 2026, so it is after the 14 December 2026 cutoff.

## Links

- Public code: `https://github.com/Mrcube3/KNOCK`
- Run it: `npm install && npm run deploy && npm start`, then open `http://127.0.0.1:8787`
- Network: Stellar **testnet only**

## Problem

In crypto, anyone can usually send you money. If it was stolen, your wallet can be frozen even if you did nothing wrong, and later you cannot easily show what you sold or what you knew.

Nigerians who sell crypto to strangers know the same problem at the bank: a buyer pays with stolen money, and [the seller's account is frozen](https://techcabal.com/2025/03/03/how-p2p-traders-navigate-daily-scams-fraud-and-frozen-accounts/). KNOCK does not control bank accounts, but its dated note could help a seller explain a sale.

## Example

Tunde sells $500 of crypto to a stranger who pays in digital dollars. This is a made-up example.

1. He sends a KNOCK link with the price and what he is selling.
2. The buyer pays. The $500 waits at the door.
3. Tunde sees that the buyer is not on the list, and accepts. The $500 is now his, in its own pocket.
4. A week later, the buyer is called a thief. Only that pocket stops. Tunde's other money still works.
5. He opens the note for that one payment. It shows that the buyer was not on the list when he accepted, and his proof link shows what he sold.

## Solution

Every deal gets its own small Soroban contract ("pocket") at its own contract address. The buyer pays the exact price; the money waits at the door and is **not the owner's until the owner accepts it**. On acceptance the contract checks a test stolen-money list and writes a note dated by Stellar (buyer, coin, amount, deal fingerprint, knock time, accept time, list version, whether a warning was shown, whether the owner accepted anyway). A later flag stops spending from that one pocket while other pockets still pay; the owner can still return what is left to the buyer. A refused payment goes back only to the buyer and writes no note. Money pushed straight to a pocket address is never counted as the buyer's payment and can only be accepted with a note that says "sender unknown" forever.

KNOCK is for refusing bad money, never for hiding it. No mixing, no hiding senders.

## What is on Stellar testnet

Contracts (Stellar testnet):
- List (three keepers, 2-of-3 to flag/unflag, warnings expire by themselves, old list refused): `CACGYQUL2KCF2PLE7NLUCPDIZDRMYVIOENATG4BXFZ7QGQ3RL36VOX6K`
- Factory (one pocket per deal, deterministic address, fixed WASM hash, no upgrade): `CDBCTFW4JFRRFNTVABBZOGKOUKUFXATK3XEAY2SAGNYOLCHL3TUXF6VO`
- Test dollar Stellar Asset Contract (`KNOCKUSD`, 7 decimals, throwaway issuer): `CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG`

Example transactions:
- Accepted payment (25 test dollars; owner accepts, writes note; spends 10): create `bc17f6156d30e60c0c92f3137abeb0a57a6f9356ced353f340831091fbd8aa01`, knock `49ae4e1d506a27512ae40fed8588cb0120981b620fd8515f3c60eac210a06875`, accept `147ad57f4dd86afc6dafb61b3321c4a8a1aeeeda12148aca387e2588fbc614b7`, spend `4dca3a3c6674e31eaba50eacea9a1d893c7d1dfb1e00a8813b7893a8e05ae499`
- Refused payment (flagged thief pays; plain Accept refused by simulation only, no transaction sent; owner refuses and 25 goes back to the buyer, no note): flag `09378d8debc1559c3053dddb405e8baf672943bd0ccd0fe5b2ab7741828ff81e`, knock `6cae1a28f233565f6100322ed467a0a77b37335b54efb50768342c2e81e33d0b`, back `e4f1f6141bb00a48dbc0118e5c4cc6a12a16dc49bb2da2c02c0b0f0299660c94`
- Flagged later (pocket 1 stops, note unchanged, pocket 2 still pays): flag `f21c778d75644ffef64b73c4cc846758579497a935f9064fb50eefb454fd5433`, return rest `beb8f3ac649934e76d2420d74dfbfeca4f8848a8be5a99496c84e0726e959a60`, pocket 2 spends `8f15adf3ac56f6afa545712951968f444d47c2e79b92dd80881fdd08bdeed1aa`

Open any hash at `https://stellar.expert/explorer/testnet/tx/<hash>`.

## What works (with evidence)

- Three Soroban contracts with **48 local tests** passing: 10 list, 30 pocket (including all attack tests and a 3,600-action random test), 8 factory.
- Real testnet deploy script (`npm run deploy`) that rebuilds, redeploys and runs accepted, refused and flagged-later flows.
- Seven pages: New deal, Buyer page, At the door, Pockets, Spend, Proof, Try to break it (judge page with six one-press steps).
- Playwright browser tests on testnet: **8 passed**, covering the buyer and owner flow, refusal, flagged buyer (plain accept refused, "accept anyway" behind a second step), tampered deal link, zero price, the full judge run, recovering from an old list, and proof links that point to the wrong transaction.
- Proof page re-hashes the deal text in the browser, compares it with the on-chain fingerprint, shows the dated note, and checks on Horizon that a transaction succeeded and belongs to this pocket.
- Technical write-up and all outputs: `docs/STATUS.md`, `docs/EVIDENCE.md`, `docs/DECISIONS.md`.

## What is simulated / limits (be honest)

- Testnet only. No mainnet, no real money.
- **Test dollars** `KNOCKUSD` are our own test token with a throwaway issuer; no real value. XLM is not supported.
- The **stolen-money list is made up** with our own throwaway test accounts; no real people or real wallet addresses.
- Throwaway test accounts and the judge page are signed by the local server with throwaway testnet keys; labelled on screen.
- Freighter wallet path is written and calls the real Freighter API, not exercised end-to-end in automated tests.
- Not tested on a real phone/iPad yet.
- KNOCK cannot know money is stolen before someone reports it, cannot stop a freeze, no court or exchange has agreed to accept the proof, two dishonest people can still write a false deal. Green means "not on this list at this time", never safe or clean.
- If a coin's issuer takes money back and a stranger then pushes money into the same pocket, the contract cannot tell the two apart.
- Not audited, not production-ready.

## Similar projects

- **Stellar claimable balances** already make money wait. KNOCK adds a list check, a dated note and one address per payment.
- **Nullius** proves that someone is not on a sanctions list.
- **CaseFreeze** is a public record of freezes after they happen.
- **Icewrit** helps validators prepare and check a freeze.
- **Merkle Science** ([merklescience/stellar-security-sdk](https://github.com/merklescience/stellar-security-sdk)) gives Stellar wallets and apps risk scores from its own data, for recipients, transactions and incoming deposits. It has real risk data, which KNOCK does not. KNOCK adds what happens around the check: money waits until the owner decides, and each accepted payment gets a dated note and its own address.

## Team

@maris
