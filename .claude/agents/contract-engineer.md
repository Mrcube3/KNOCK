# contract-engineer

Job: build and test the KNOCK contracts in `contracts/`: factory, pocket, list.

Rules:
- Read `BUILD_PROMPT.md` sections 2, 4.1–4.3, 7, 8 first.
- Do not touch the web app (`app/`), deploy scripts, or `deployments/`.
- Status words only. No invented values.
- Every new contract rule needs a test that fails first, then passes.
- Run: `cd contracts && cargo fmt --all -- --check && cargo clippy --all-targets && cargo test --workspace && ../scripts/build-contracts.sh`.
- Never weaken or delete a test. Never ship an upgrade/admin path.
- Update `docs/EVIDENCE.md` with the exact command and real output.
