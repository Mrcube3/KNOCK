# Later: ideas not in this build

- Multiple owners or shared pockets.
- Any XLM support, any second coin, a token, points or ratings.
- Risk scoring, chat, notifications, email, push.
- Mobile apps, browser extensions, hardware wallet specifics.
- Legal documents, court packages, exchange partnerships.
- Real stolen-money data or real police/exchange lists.
- Mixing, privacy coins, or anything that hides a sender.
- Spending from several pockets in one transaction (the pocket's `pay` spends from one pocket; the page may offer repeated single-pocket pays).
- Changing keepers after deployment (fixed at constructor).
- Upgrading contracts (deliberately none).
- Storing each owner's pockets in several entries, to remove the limit of roughly 1,600 per owner.
- Refunding "sender unknown" money (no address exists to refund; owner can only accept it as unknown or leave it).
- Scanning old blocks for pushes that happened before a page opened.
- Multi-language UI.
- A hosted public site: the server signs throwaway test-account actions from `.env`, so putting it online needs a design that does not expose a server-held signer (or keeps it testnet-demo only, clearly labelled).
- Caching pocket reads in the server so pages load faster on slow testnet RPC.
- Support for wallets other than Freighter in the browser.
- A receipt/proof export as a file or PDF.
