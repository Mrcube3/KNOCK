# Put the demo online

One small container, always on. Testnet only.

## What the host must offer

- Runs a `Dockerfile`, with HTTPS in front
- **One** running copy that does not sleep. Runs and limits are kept in memory
- Secret settings (environment variables)
- About 512 MB of memory

## Settings

| Name | Value |
|---|---|
| `DEPLOYER_SECRET`, `ISSUER_SECRET`, `KEEPER1_SECRET`, `KEEPER2_SECRET`, `DEMO_ISSUER_SECRET`, `DEMO_MASTER_SECRET` | From your local `.env`. Add them as **secrets**, never in a file |
| `PORT` | Usually set by the host |
| `ADDRESS_HEADER` | The header in which the host names the visitor. The image uses `X-Forwarded-For`. **On Railway, set `X-Real-IP`** |
| `SHOPS_READY` | How many two-shops runs to keep prepared. Start with `4` |

All six are throwaway testnet keys. They must match the files in `deployments/`.

Visitor limits depend on `ADDRESS_HEADER`. If that header does not arrive, all visitors share one limit, and the log says so. In a list of addresses, the last one is used.

## Start it

1. Point the host at this repository and its `Dockerfile`.
2. Add the settings above.
3. Set the health check to `/api/health`.
4. Open the address in a private window and press **Send stolen money to both**, twice.

## Watch it

`/api/health` shows whether Stellar answers, how many two-shops runs are ready, and whether testnet was reset.

Each two-shops run uses about 21 test XLM, and each new visitor about 22. The funder starts with 10,000.

## When testnet is reset

The pages say so. Run `npm run deploy` on your computer, commit the new files in `deployments/`, and deploy again.

## Not tested

The automatic checks on GitHub build this image, but it has not been run on a host yet.
