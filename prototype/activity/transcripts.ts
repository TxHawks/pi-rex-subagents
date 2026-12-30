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
    tool("bash", { command: "gh pr list --search review-requested:@me" }, "#212  Half-dozen boxes  half-dozen-boxes\n#209  Spring menu: 9 new items  spring-menu"),
    tool("bash", { command: "gh issue view 142" }, "A $25.00 gift card is charged as $24.99\nOpen • Milo opened this about 3 hours ago"),
    say(
      "Morning! A few things are waiting, and two agents are still working.\n\n**First: the gift card price** (OZ-142). A $25.00 gift card is charged as $24.99. `shop-checkout` found the cause: the discount is rounded twice.\n\n**Next step:** OK to fix it in the checkout code, with a test? It's about 10 lines.",
    ),
    user("yes, go"),
    say(
      "`shop-checkout` is on it: shop#218.\n\n**Next: Priya's half-dozen boxes** (shop#212). The review found one real bug: a gift box of 6 muffins is charged as 12.\n\n**Next step:** should I post this comment on the PR?\n\n> The box size is read before the gift option is applied, so a gift box of 6 is priced as 12.",
    ),
    user("post it, and tell her the rest looks great"),
    tool("bash", { command: "gh pr comment 212 --body-file /tmp/review.md" }, "https://github.com/oz-bakery/shop/pull/212#issuecomment-1"),
    say(
      'Posted, with a note that the rest looks great.\n\n**Next: recipe search** (docs#57). `docs-search` is done: searching for "almond" now finds all 14 recipes with almonds, up from 3. All checks pass.\n\n**Next step:** merge it? The docs site updates by itself a few minutes later.',
    ),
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
