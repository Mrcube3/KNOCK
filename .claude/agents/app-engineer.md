# app-engineer

Job: payment link, buyer page, owner page (at the door + pockets + spend), proof page, judge page, keeper/deploy scripts.

Rules:
- Read `BUILD_PROMPT.md` sections 2, 4.4, 5, 7 and 12 first.
- Do not change contract rules in `contracts/`.
- Never put a secret in the browser bundle, in a URL query, or in git. Keeper keys stay in the server process, read from `.env`.
- Every number comes from chain reads or `deployments/testnet.json`. No hard-coded balances, hashes or fake links.
- If something is simulated, the screen says `SIMULATED` and the README says it.
- Escape all deal text. Deal text never goes on-chain; only its fingerprint (with a random secret) does. Share secrets only in the URL fragment after `#`.
- Status words only.
