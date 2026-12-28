#!/usr/bin/env bash
# Build all three contracts. Copies the results to contracts/wasm, which the
# deploy script uses, and to the fixture the factory tests deploy. Stops if the
# pocket's code would change, because every KNOCK page checks that exact code.
set -euo pipefail
cd "$(dirname "$0")/../contracts"
stellar contract build
built=target/wasm32v1-none/release
if ! (cd "$built" && shasum -a 256 -c ../../../wasm/SHA256SUMS); then
  echo "The build differs from contracts/wasm. Nothing was replaced." >&2
  exit 1
fi
cp "$built"/knock_{pocket,list,factory}.wasm wasm/
cp "$built/knock_pocket.wasm" knock_factory/fixtures/knock_pocket.wasm
