# KNOCK — video script (2 minutes or less)

Only things that really work. Record on the local app (`npm start`, `http://127.0.0.1:8787`) and Stellar Expert **testnet**. The judge run takes about 1.6 minutes in real time; speed up the waiting between transactions with a time-lapse or jump-cut on screen while saying so ("sped up here"). Never fake or edit a result.

Total spoken words: about 260 (≈ 2 minutes at a calm pace). Target length: 1 min 50 s.

## 0:00–0:15 — The problem and the idea

**Screen:** KNOCK home page (`#/` New deal) with the line "KNOCK — a wallet with a door" and the honest footer.

**Voice:**
"In crypto, anyone can send you money. If it was stolen, your wallet can be frozen even if you did nothing wrong. KNOCK is a wallet with a door: money waits at the door until you say yes. Each accepted payment lives alone at its own address, with a note dated by Stellar."

On-screen caption: *Stellar testnet · test dollars · throwaway accounts.*

## 0:15–1:25 — Try to break it (the judge page)

**Screen:** click **Try to break it** (`#/judge`). Press **Start the run**. Time-lapse the ~40 s "Starting on testnet".

**Voice:**
"Let's try to break it. Start creates three fresh pockets for a throwaway test owner and puts the test thief on the made-up test list."

Press the six buttons in order (time-lapse the waiting; show each green *Done — ran on testnet*):

1. **Test thief pays pocket C.** — "The flagged thief pays. The money waits at the door."
2. **Owner tries Accept, then refuses.** — "The owner tries a plain Accept. The contract refuses — simulation only, nothing sent, no transaction link. So the owner refuses: the money goes back to the thief, and no note is written."
3. **Buyer 1 pays pocket A, owner accepts.** — "A clean buyer pays pocket A. The owner accepts, and the contract writes the dated note."
4. **Flag buyer 1 later, try A, use B.** — "Now two keepers flag that buyer. Spending from pocket A is refused, and its note never changes. At the same time, buyer 2 pays pocket B, the owner accepts and spends ten — a separate pocket with a separate buyer still works."
5. **Return the rest of pocket A.** — "The owner returns what is left to the flagged buyer. It works even while flagged."
6. **Push 30 to C, owner accepts unknown money.** — "Someone pushes money straight into pocket C, around the door. There is no trusted sender, so it's shown as sender unknown — and the note says sender unknown forever."

## 1:25–1:45 — Proof page

**Screen:** open the proof link for deal 1 (from `deployments/testnet.json`, `flows.accepted.pagePaths.proof`, or from the result box).

**Voice:**
"On the Proof page, the browser hashes the deal text again and checks it against the fingerprint fixed in the pocket: match. The dated note is here. Horizon testnet confirms the transaction exists and succeeded. Edit the deal text in the link, and the check says it does not match."

On-screen caption: *This does not stop a freeze and is not legal advice.*

## 1:45–1:50 — Honest close

**Screen:** contract IDs on screen (list `CACGYQ…VOX6K`, factory `CDBCT…XF6VO`, test dollar `CDQVBP…S4AG`) or the Proof page footer.

**Voice:**
"Testnet only. Test dollars, a made-up list, throwaway accounts. Green means 'not on this list at this time' — never safe or clean. KNOCK can't stop a freeze, and no court or exchange has agreed to accept the proof. All tests and links are in the README."

## Recording checklist

- [ ] Server running: `npm start`; open `http://127.0.0.1:8787/#/judge`.
- [ ] Fresh judge run: press **Start**, wait for the ready steps (or reuse a run started just before recording; the page restores it from session storage).
- [ ] Browser zoom ~90–100%, no other tabs, no `.env` visible anywhere on screen.
- [ ] Stellar Expert links open testnet (`stellar.expert/explorer/testnet/...`).
- [ ] Do not show secrets; only public keys, contract IDs and hashes.
- [ ] Uploading the video needs the owner's clear yes first (rule 14).
