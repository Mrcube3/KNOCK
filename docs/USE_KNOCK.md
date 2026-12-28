# Use KNOCK in another wallet or shop

You need two things: ask the factory for a pocket, and check any pocket before you pay it. [`examples/create-and-check.mjs`](../examples/create-and-check.mjs) does both on testnet with a new key:

```bash
npm install
node examples/create-and-check.mjs
```

Addresses are in [`deployments/testnet.json`](../deployments/testnet.json).

## Make a pocket

Call `create(owner, deal, coin, price, last_day, salt)` on the factory. The owner signs.

| Argument | Meaning |
|---|---|
| `owner` | The seller's address |
| `deal` | 32-byte fingerprint of the deal text (see below) |
| `coin` | The coin's contract address |
| `price` | Exact price in the coin's smallest unit |
| `last_day` | Unix time in seconds. After it, nobody can pay or accept |
| `salt` | 32 random bytes |

It returns the pocket's address. The fingerprint is the SHA-256 of these lines, joined by line breaks: `knock_deal_v1`, a random 32-byte secret in hex, the deal text, the price, the coin, and the last day. Send the text and the secret to the buyer privately.

## Check a pocket before paying

Never ask a contract whether it is real. A fake one can copy every answer. In this order:

1. Read the contract's own ledger entry. It must run plain Wasm code with hash `cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da`. Refuse shared code, because its owner can change it.
2. Only then call `status()`. Check the warning list, the coin, the price and the deal fingerprint.
3. Show the buyer who the owner is.
4. If any step cannot be done, do not pay.

[`scripts/lib/pocket-check.mjs`](../scripts/lib/pocket-check.mjs) is 50 lines you can copy. [`app/src/pocketCheck.ts`](../app/src/pocketCheck.ts) does step 1 in a browser with no library.

## Use a pocket

| Call | Who signs | What it does |
|---|---|---|
| `knock(from)` | Buyer | Pays the exact price. The money waits |
| `open(deal, even_if_flagged)` | Owner | Accepts and writes the note |
| `back(by)` | Buyer or owner | Before acceptance, returns the money to the buyer |
| `pay(to, amount)` | Owner | Spends from this pocket |
| `return_to_sender()` | Owner | After acceptance, returns what is left to the buyer |
| `status()`, `note()` | Nobody | Read |

The warning list and coins on testnet are ours and have no real value.
