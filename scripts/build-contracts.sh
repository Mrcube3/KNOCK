#!/usr/bin/env bash
# Build all three contracts for wasm32v1-none and refresh the fixture the
# factory tests deploy. Uses `stellar contract build` (spec shaking included).
set -euo pipefail
cd "$(dirname "$0")/../contracts"
stellar contract build
mkdir -p knock_factory/fixtures
cp target/wasm32v1-none/release/knock_pocket.wasm knock_factory/fixtures/knock_pocket.wasm
echo "built:"
ls -la target/wasm32v1-none/release/knock_*.wasm
