// PROTOTYPE, throwaway. A fake model that replays scripted turns, so real pi runs real tools without spending anything.
import {
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  createAssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Block = { think: string } | { say: string } | { call: string; args: Record<string, unknown> };

const think = (text: string): Block => ({ think: text });
const say = (text: string): Block => ({ say: text });
const bash = (command: string): Block => ({ call: "bash", args: { command } });
const read = (path: string): Block => ({ call: "read", args: { path } });

export const scenarios: { name: string; prompt: string; turns: Block[][] }[] = [
  {
    name: "Short",
    prompt: "is anything of mine still open?",
    turns: [[bash("gh pr list --author @me")], [say("One: **the spring menu** (shop#209). Dana wants to merge it, and it's waiting for you.")]],
  },
  {
    name: "Normal",
    prompt: "merge it. what's next?",
    turns: [
      [think("Before merging I should see whether Dana's PR is approved and whether its checks pass."), bash("gh pr view 209 --repo oz-bakery/shop")],
      [
        think("Only the photo check is still running. I'll wait for it, so the answer to Dana is a clear yes or no."),
        bash("gh run watch 8841 --repo oz-bakery/shop"),
      ],
      [think("All green. Merging."), bash("gh pr merge 209 --squash")],
      [bash("gh pr view 212 --comments"), read("src/box.ts")],
      [
        say(
          "Merged. The spring menu is live in a few minutes.\n\n**Next: Priya's half-dozen boxes** (shop#212). The review found one real bug: a gift box of 6 muffins is charged as 12.\n\n**Next step:** should I post this comment on the PR?\n\n> The box size is read before the gift option is applied, so a gift box of 6 is priced as 12.",
        ),
      ],
    ],
  },
  {
    name: "Long",
    prompt: "the order tests fail now and then. find out why and fix it",
    turns: [
      [think("Reproduce it first. If I can't make it fail, I can't tell whether I fixed it."), bash("npm test -- --repeat 50")],
      [say("I can reproduce it: 3 of 50 runs fail. Looking for the cause now."), read("src/orders.ts"), read("test/orders.test.ts"), bash("git log --oneline -8 -- src/orders.ts")],
      [think("Both timers are created in the same tick. When they fire in the same millisecond their order isn't guaranteed, and the test assumes it is."), bash("rg -n setTimeout src test")],
      [
        think("Sort by pickup time instead of relying on the timers."),
        {
          call: "edit",
          args: {
            path: "src/orders.ts",
            edits: [{ oldText: "  return due;", newText: "  // Timers can fire in the same millisecond, so the order they fire in means nothing.\n  return due.sort((a, b) => a.pickup - b.pickup);" }],
          },
        },
      ],
      [bash("npm test -- --repeat 200")],
      [bash("git diff --stat"), bash("npm run lint")],
      [
        say(
          "Fixed. Two timers could fire in the same millisecond, and the test expected the orders in a fixed sequence. `src/orders.ts` now sorts them by pickup time.\n\nIt passed 200 runs in a row. Before, it failed 3 of 50.\n\n**Next step:** OK to push it to shop#219?",
        ),
      ],
    ],
  },
  {
    name: "Failure",
    prompt: "send Dana the preview link",
    turns: [
      [bash("npm run preview")],
      [think("The port is taken. I'll try another one."), bash("npm run preview -- --port 4001")],
      [say("I can't: the preview needs `PREVIEW_TOKEN`, and it isn't set here.\n\n**Next step:** can you add it to `.env`? Then I'll send Dana the link.")],
    ],
  },
  {
    name: "Image",
    prompt: "how does the new oven timer look?",
    turns: [[bash("npm run screenshot timer"), read("timer.png")], [say("The start button is cut off on the right. Everything else matches the design.")]],
  },
];

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(new Error("aborted"))), { once: true });
  });

const text = (content: unknown): string =>
  typeof content === "string" ? content : (content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("");

function stream(model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions): AssistantMessageEventStream {
  const out = createAssistantMessageEventStream();
  const at = context.messages.findLastIndex((m) => m.role === "user");
  const prompt = at < 0 ? "" : text((context.messages[at] as { content: unknown }).content);
  const step = context.messages.slice(at + 1).filter((m) => m.role === "assistant").length;
  const blocks = scenarios.find((s) => s.prompt === prompt)?.turns[step] ?? [
    say("(prototype) I only know the scripted messages. Start one with the buttons above the editor."),
  ];
  const message: AssistantMessage = {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: "pending",
    timestamp: Date.now(),
  };
  (async () => {
    try {
      out.push({ type: "start", partial: message });
      await sleep(500, options?.signal);
      for (const block of blocks) {
        const i = message.content.length;
        if ("call" in block) {
          const toolCall = { type: "toolCall" as const, id: `call_${crypto.randomUUID().slice(0, 8)}`, name: block.call, arguments: {} };
          message.content.push(toolCall);
          out.push({ type: "toolcall_start", contentIndex: i, partial: message });
          await sleep(150, options?.signal);
          toolCall.arguments = block.args;
          out.push({ type: "toolcall_delta", contentIndex: i, delta: JSON.stringify(block.args), partial: message });
          out.push({ type: "toolcall_end", contentIndex: i, toolCall, partial: message });
          continue;
        }
        const thinking = "think" in block;
        const full = thinking ? block.think : block.say;
        const target: any = thinking ? { type: "thinking", thinking: "", thinkingSignature: "" } : { type: "text", text: "" };
        message.content.push(target);
        out.push({ type: thinking ? "thinking_start" : "text_start", contentIndex: i, partial: message });
        for (const word of full.match(/\S+\s*/g) ?? []) {
          target[thinking ? "thinking" : "text"] += word;
          out.push({ type: thinking ? "thinking_delta" : "text_delta", contentIndex: i, delta: word, partial: message });
          await sleep(22, options?.signal);
        }
        out.push({ type: thinking ? "thinking_end" : "text_end", contentIndex: i, content: full, partial: message });
      }
      message.stopReason = blocks.some((b) => "call" in b) ? "toolUse" : "stop";
      out.push({ type: "done", reason: message.stopReason, message });
    } catch {
      message.stopReason = "aborted";
      message.errorMessage = "Request was aborted";
      out.push({ type: "error", reason: "aborted", error: message });
    }
    out.end();
  })();
  return out;
}

export function registerOven(pi: ExtensionAPI) {
  pi.registerProvider("prototype", {
    baseUrl: "http://localhost",
    apiKey: "none",
    api: "prototype-api",
    models: [
      {
        id: "oven",
        name: "Oven (fake)",
        reasoning: true,
        input: ["text", "image"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 200_000,
        maxTokens: 8000,
      },
    ],
    streamSimple: stream,
  });
}
