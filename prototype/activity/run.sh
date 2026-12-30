#!/bin/sh
# PROTOTYPE, throwaway. Run in a terminal: pnpm prototype:activity
# Uses a copy of the user's pi settings, so nothing done in here changes them.
set -e
here=$(cd "$(dirname "$0")" && pwd)
agent=${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pi-activity-prototype.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/agent" "$tmp/shop/src" "$tmp/shop/test"
for f in "$agent"/*; do
  case "$(basename "$f")" in settings.json|sessions|auth.json|pi-crash.log) ;; *) ln -s "$f" "$tmp/agent/" ;; esac
done
node -e 'const fs = require("fs"); const [, from, to] = process.argv; const s = fs.existsSync(from) ? JSON.parse(fs.readFileSync(from, "utf8")) : {}; s.hideThinkingBlock = process.env.SHOW_THINKING ? false : true; delete s.enabledModels; s.shellCommandPrefix = `export PATH="${process.argv[3]}:$PATH"`; fs.writeFileSync(to, JSON.stringify(s))' "$agent/settings.json" "$tmp/agent/settings.json" "$here/bin"
cat > "$tmp/shop/src/orders.ts" <<'TS'
import type { Order } from "./types.ts";

/** Orders that are due, in the order they should be sent. */
export async function dueOrders(orders: Order[]): Promise<Order[]> {
  const due: Order[] = [];
  for (const order of orders) {
    // Wait until it's time for the pickup.
    setTimeout(() => due.push(order), order.pickup - Date.now());
  }
  await settled(orders);
  return due;
}
TS
printf 'test("orders are sent in pickup order", async () => {\n  const orders = [order("rye", 10), order("almond", 10)];\n  expect(await dueOrders(orders)).toEqual(orders);\n});\n' > "$tmp/shop/test/orders.test.ts"
printf 'export function price(box: Box): number {\n  const size = box.size;\n  if (box.gift) applyGift(box);\n  return size * box.each;\n}\n' > "$tmp/shop/src/box.ts"
cp "$here/timer.png" "$tmp/shop/timer.png"
session=$(node -e 'import(process.argv[1]).then((m) => console.log(m.writeSession(process.argv[2], "assistant")))' "$here/transcripts.ts" "$tmp/shop")
cd "$tmp/shop"
PI_CODING_AGENT_DIR="$tmp/agent" pi --no-approve --offline --no-mcp --model prototype/oven --session "$session" -e "$here/index.ts" "$@" || true
