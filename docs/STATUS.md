# Status

Updated 2026-12-28. Status words are explained in [`EVIDENCE.md`](EVIDENCE.md).

| Part | Status |
|---|---|
| Pocket contract | `WORKS ON TESTNET`, 30 tests |
| Warning list contract | `WORKS ON TESTNET`, 10 tests |
| Factory contract | `WORKS ON TESTNET`, 8 tests |
| Deploy script | `WORKS ON TESTNET` |
| New deal, buyer, door, pockets, spend, proof and judge pages | `WORKS ON TESTNET`, 8 browser tests |
| Warning list entries, test dollars, one-press test accounts | `SIMULATED`, labelled on screen |
| Freighter wallet buttons | `WRITTEN`, not run with the real extension |
| Physical phone and tablet | Not tested |
| Public site | None, runs locally |

## Known limits

- A pocket cannot tell money pushed in after an issuer clawback from the buyer's money. The owner can spend it, up to what the record says is left.
- One owner's list of pockets is a single storage entry. At 40 bytes per pocket and a 64 KB network limit, it has room for roughly 1,600.
- Accepting and spending need a list confirmation from the last hour, so a real list would need keepers who are always available.
- A pocket accepted as "sender unknown" is not checked against the list, because there is no address to check.

## Next

1. Test the Freighter path with the real extension set to Testnet.
2. Test the pages on a physical phone and tablet: run `HOST=0.0.0.0 npm start` and open `http://<computer-ip>:8787` on the same trusted Wi-Fi.
