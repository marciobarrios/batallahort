#!/bin/sh
# Runs the project's own Blood compiler in sim/.
set -eu
cd "$(dirname "$0")/.."
ROOT=$PWD
BLOOD="$ROOT/.toolchain/home/.blood/bin/blood"
[ -x "$BLOOD" ] || { echo "Blood is missing. Run: npm run setup:blood" >&2; exit 1; }

# WebAssembly needs wasm-ld: from lld, or the one that comes with Rust.
if [ -z "${BLOOD_WASM_LD:-}" ] && ! command -v wasm-ld >/dev/null 2>&1; then
  RUST=$(rustc --print sysroot 2>/dev/null || true)
  for FOUND in "$RUST"/lib/rustlib/*/bin/gcc-ld/wasm-ld; do
    if [ -x "$FOUND" ]; then BLOOD_WASM_LD=$FOUND; export BLOOD_WASM_LD; fi
  done
fi

cd sim
HOME="$ROOT/.toolchain/home" exec "$BLOOD" "$@"
