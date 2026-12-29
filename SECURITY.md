# Security

KNOCK is a testnet demo. It has not been audited. Do not use it with real money.

## What is protected

- **The buyer's money** can only wait, go to the seller's pocket balance on acceptance, or go back to the buyer.
- **The seller's other pockets.** Each payment has its own contract address, so a later warning or a freeze on one does not stop the others.
- **The dated note** is written once. The pocket has no upgrade function and no admin.
- **The buyer against a fake link.** Before anything can be paid, the page reads the contract's code hash from Stellar's public server, and the KNOCK server makes the same check with the list and the coin. If either check fails or cannot be made, paying is off.

## What you have to trust

- **The three keepers.** Two of them together can flag anyone. If none confirms the list for an hour, accepting and spending stop.
- **The coin's company.** It can freeze any address, including every pocket of one owner.
- **The page you opened.** A copy of the whole website could show anything. Check the address in your browser.
- **The KNOCK server,** for the test accounts, because it signs for them. It never sees the key of someone using the Varial wallet (formerly Freighter). Varial shows the transaction before you approve it.
- **Stellar's public server,** which answers the check.

## Known limits

- **A real pocket can belong to the wrong person.** The check proves the code, not who the seller is. The page shows the seller's address and asks the buyer to compare it.
- **Anyone with the link can pay first,** and a pocket takes one payment. The seller can send it back and make a new link.
- **After a clawback,** a pocket cannot tell money pushed in by a stranger from the buyer's money. The owner can then spend it, up to what the record says is left.
- **The server keeps limits and runs in memory,** so it must run as one process.

## The public demo server

- Each visitor gets their own test accounts, from a random cookie that page scripts cannot read.
- A visitor names an action. The server chooses the accounts, the recipient and, on the judge and two-shops pages, the amounts. On New deal the visitor may type a price, up to 500 test dollars.
- There are limits per address and for everyone, a 64 KB limit on requests, and requests from other websites are refused.
- Keepers only flag accounts that the server created.

## Report a problem

Open an issue at https://github.com/Mrcube3/KNOCK/issues. This is a testnet demo, so there is no real money at risk.
