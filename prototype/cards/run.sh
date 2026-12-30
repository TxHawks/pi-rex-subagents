#!/bin/sh
# PROTOTYPE, throwaway. Run inside a rex pane: pnpm prototype:cards
set -e
[ -n "$REX_BLOCK" ] || { echo "Run this inside a rex pane."; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
export CARDS_PROTOTYPE_DIR="${TMPDIR:-/tmp}/pi-cards-prototype-$$"
mkdir -p "$CARDS_PROTOTYPE_DIR"
session=$(node -e 'import(process.argv[1]).then((m) => console.log(m.writeSession(process.argv[2], "assistant")))' "$here/transcripts.ts" "$CARDS_PROTOTYPE_DIR")
cd "$CARDS_PROTOTYPE_DIR"
pi --session "$session" --no-approve -e "$here/index.ts" || true
rm -rf "$CARDS_PROTOTYPE_DIR"
