# KNOCK, for people and tools working on the code

A payment waits in its own small Stellar contract (a pocket) until the seller accepts it. Testnet only.

## One command

```bash
npm install && npm run demo
```

It needs Node 22.18 or newer. It creates throwaway testnet keys in `.env`, deploys, and starts http://127.0.0.1:8787. No Rust.

## Where things are

| Path | What |
|---|---|
| `contracts/knock_pocket`, `knock_list`, `knock_factory` | The three contracts. **Do not change them:** every page checks the pocket's exact code |
| `contracts/wasm` | The built contracts and their hashes |
| `app/server` | The server, one file per job. Start at `server.mjs` |
| `app/src` | The pages. `pocketCheck.ts` is the browser's own check |
| `scripts/lib` | Chain helpers, deal fingerprints and the pocket check |
| `demo/fake_pocket` | A labelled fake pocket, for the demo only |
| `deployments` | Addresses and transactions on testnet |

## Tests

| Command | What |
|---|---|
| `npm run test:contracts` | 48 contract tests (needs Rust) |
| `npm run test:logic` | Fingerprints, links, safe retries and the pocket check |
| `npm run test:e2e` | Browser tests on testnet. Run `npx playwright install chromium` once first |

Results are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

## Simulated

The warning list, both test coins and their companies, the one-press test accounts and the fake pocket are ours. The pages say so.

## Rules

- Testnet only. No secrets in code, pages, logs or commits.
- Green means "not on this list at this time". Never write that money is clean or safe.
- KNOCK refuses bad money. It never hides money: no mixing, no hidden senders.
