#!/bin/bash
# The same on Linux, with 4 cores like GitHub's machines and the newest rex snapshot. Needs podman.
# 3 at once needed about 950 MB. With too little memory, pis are killed and the tests time out.
cd "$(dirname "$0")" && tar cf - -- *.ts *.sh | podman run -i --rm --cpus 4 --memory 1300m docker.io/library/node:22.19.0-bookworm-slim bash -c '
  set -e
  mkdir /w && tar xf - -C /w
  apt-get update -qq && apt-get install -y -qq curl ca-certificates
  curl -fsSL https://pkgs.superlogical.com/rex/install.sh -o /tmp/install.sh
  sh /tmp/install.sh --channel snapshot
  useradd -m runner && chown -R runner /w
  su runner -c "cd /w && npm init -y && npm pkg set type=module && npm i --no-audit --no-fund @earendil-works/pi-coding-agent@1.12.0"
  echo ==== && rex version
  su runner -c "cd /w && export PI_CLI=/w/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js && node --test basic.test.ts && bash measure.sh 3"
' 2>/dev/null | sed -n '/^====/,$p'
