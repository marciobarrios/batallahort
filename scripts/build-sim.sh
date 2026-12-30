#!/bin/sh
# Compiles the rules to public/sim.wasm.
# -Os, because Clang 23.1.0 to 23.1.7 can miscompile loops at -O2 and -O3.
set -eu
cd "$(dirname "$0")/.."
sh scripts/blood.sh build sim.root --target wasm32-unknown-unknown --emit cdylib --opt s -o "$PWD/public/sim.wasm"
