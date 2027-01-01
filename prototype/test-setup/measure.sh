#!/bin/bash
# Runs load.ts 24 times, $1 at once.
cd "$(dirname "$0")" && mkdir -p many && trap 'rm -rf many' EXIT
for i in $(seq 24); do echo "import '../load.ts'" > "many/$i.test.ts"; done
node --test --test-reporter=tap --test-concurrency="${1:-12}" many/*.test.ts | grep -E '^# (pass|fail|duration)|Timed out'
