#!/bin/sh
# Installs the pinned Blood compiler into .toolchain/, without touching the home folder.
set -eu
cd "$(dirname "$0")/.."
VERSION=$(cat .blood-version)
mkdir -p .toolchain/home
curl -fsSL https://blood-lang.org/install.sh -o .toolchain/install.sh
HOME="$PWD/.toolchain/home" sh .toolchain/install.sh --version "$VERSION" --root "$PWD/.toolchain/home/.blood"
