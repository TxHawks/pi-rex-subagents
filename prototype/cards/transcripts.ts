// PROTOTYPE, throwaway. Writes fake pi sessions so every pane shows a believable conversation.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Turn = { user: string } | { say: string } | { tool: string; args: object; out: string };

const user = (text: string): Turn => ({ user: text });
const say = (text: string): Turn => ({ say: text });
const tool = (name: string, args: object, out: string): Turn => ({ tool: name, args, out });

export const transcripts: Record<string, Turn[]> = {
  assistant: [
    user("morning! what needs me?"),
    say(
      "Morning! A few things are waiting, and two agents are still working.\n\n**First: the gift card price** (OZ-142). A $25.00 gift card is charged as $24.99. `shop-checkout` found the cause: the discount is rounded twice.\n\n**Next step:** OK to fix it in the checkout code, with a test? It's about 10 lines.",
    ),
    user("yes, go"),
    say(
      "`shop-checkout` is on it: shop#218.\n\n**Next: Priya's half-dozen boxes** (shop#212). The review found one real bug: a gift box of 6 muffins is charged as 12.\n\n**Next step:** should I post this comment on the PR?\n\n> The box size is read before the gift option is applied, so a gift box of 6 is priced as 12.",
    ),
    user("post it, and tell her the rest looks great"),
    say(
      'Posted, with a note that the rest looks great.\n\n**Next: recipe search** (docs#57). `docs-search` is done: searching for "almond" now finds all 14 recipes with almonds, up from 3. All checks pass.\n\n**Next step:** merge it? The docs site updates by itself a few minutes later.',
    ),
  ],
  "shop-checkout": [
    user("A $25.00 gift card is charged as $24.99 (OZ-142). Find the cause and fix it, with a test."),
    tool(
      "read",
      { path: "src/checkout/total.ts" },
      "export function total(cart: Cart): number {\n  const subtotal = cart.items.reduce((sum, i) => sum + i.price * i.count, 0);\n  const discount = round(discountFor(cart));\n  return round(subtotal - round(discount * 1.0001));\n}",
    ),
    say("The discount is rounded on line 7 and again on line 8. I'll keep the first one."),
    tool("bash", { command: "npm test" }, "✓ keeps the half-dozen price\n✓ saves the pickup time\n✓ sends one receipt per order\n… refunds a gift card"),
    say("Now the whole checkout suite, to make sure the other discounts didn't change."),
  ],
  "docs-search": [
    user("Searching the recipes for an ingredient should find every recipe that uses it."),
    tool("bash", { command: "pnpm test search" }, "✓ almond finds 14 recipes\n✓ rye finds 6 recipes"),
    say('Done. Searching for "almond" finds all 14 recipes with almonds, up from 3. All checks pass on docs#57.'),
  ],
  "flaky-tests": [
    user("The order tests fail now and then. Find out why and make them reliable."),
    tool("bash", { command: "npm test -- --repeat 50" }, "47 passed\n3 failed: orders are sent in pickup order"),
    say("It fails about 1 run in 20, whenever two timers fire in the same millisecond."),
  ],
  "review-shop-212": [
    user("Review shop#212, Priya's half-dozen boxes."),
    tool("bash", { command: "gh pr diff 212" }, "+  const size = box.size;\n+  if (box.gift) applyGift(box);"),
    say("One real bug: the box size is read before the gift option is applied, so a gift box of 6 is priced as 12."),
  ],
  "read-changelog": [
    user("What breaks between Stripe v17 and v19?"),
    tool("bash", { command: "npm view stripe versions --json | tail -5" }, '"18.5.0",\n"19.0.0",\n"19.1.0"'),
    say("Reading the changelog for both major versions."),
  ],
  "test-ideas": [
    user("List the discount cases that total.test.ts doesn't cover."),
    tool("read", { path: "test/total.test.ts" }, 'test("applies a 10% discount", () => { … });\ntest("rounds to cents", () => { … });'),
    say("Three cases are missing so far: a zero price, a discount above the price, and two discounts at once."),
  ],
};

const generic: Turn[] = [user("(prototype: this one has no transcript of its own)"), say("Working on it.")];

export function writeSession(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  let n = 0;
  let parentId: string | null = null;
  const out: object[] = [{ type: "session", version: 3, id: crypto.randomUUID(), timestamp: new Date(now).toISOString(), cwd: dir }];
  const add = (message: object) => {
    const id = (++n).toString(16).padStart(8, "0");
    out.push({ type: "message", id, parentId, timestamp: new Date(now + n).toISOString(), message: { ...message, timestamp: now + n } });
    parentId = id;
  };
  const assistant = (content: object[], stopReason: string) =>
    add({
      role: "assistant",
      content,
      api: "anthropic-messages",
      provider: "anthropic",
      model: "claude-opus-5-6",
      stopReason,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    });
  for (const turn of transcripts[name] ?? generic) {
    if ("user" in turn) add({ role: "user", content: turn.user });
    else if ("say" in turn) assistant([{ type: "text", text: turn.say }], "stop");
    else {
      const id = `call_${n}`;
      assistant([{ type: "toolCall", id, name: turn.tool, arguments: turn.args }], "toolUse");
      add({ role: "toolResult", toolCallId: id, toolName: turn.tool, content: [{ type: "text", text: turn.out }], isError: false });
    }
  }
  const file = join(dir, `${name}.jsonl`);
  writeFileSync(file, `${out.map((o) => JSON.stringify(o)).join("\n")}\n`);
  return file;
}
