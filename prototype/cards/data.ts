// PROTOTYPE, throwaway. Fake cards, queue and scripted events.

export type State = "working" | "waiting" | "idle" | "done" | "question" | "approval" | "crashed";

export interface Card {
  name: string;
  kind: "agent" | "subagent";
  role?: string;
  state: State;
  /** Seconds in this state when the prototype started. */
  secs: number;
  repo?: string;
  branch?: string;
  pr?: string;
  /** Context used and available, in thousands of tokens. */
  ctx: number;
  window: number;
  model: string;
  /** Running subagents. */
  subs?: number;
  /** Tool calls it cycles through, shown until it has sent a report. */
  tools: string[];
  /** Latest report. */
  report?: string;
}

export interface QueueItem {
  text: string;
  from?: string;
}

export interface World {
  cards: Card[];
  queue: QueueItem[];
}

const agent = (name: string, state: State, mins: number, rest: Partial<Card>): Card => ({
  name,
  kind: "agent",
  state,
  secs: mins * 60,
  model: "claude-opus-5-6",
  ctx: 0,
  window: 1000,
  tools: [],
  ...rest,
});
const sub = (name: string, role: string, secs: number, ...tools: string[]): Card => ({
  name,
  kind: "subagent",
  role,
  state: "working",
  secs,
  model: role === "scout" ? "claude-haiku-5-5" : "claude-sonnet-5-6",
  ctx: Math.ceil(secs / 5),
  window: role === "scout" ? 200 : 1000,
  tools,
});

const checkout = () =>
  agent("shop-checkout", "working", 6, {
    repo: "shop@gift-cards",
    branch: "gift-card-price",
    pr: "#218",
    ctx: 62,
    subs: 1,
    tools: ["bash: npm test", "read: src/checkout/total.ts", "edit: test/gift-card.test.ts"],
    report: "Found it: the discount is rounded twice. Fixing it with a test.",
  });
const docs = () =>
  agent("docs-search", "done", 6, {
    repo: "docs@search",
    branch: "search-by-ingredient",
    pr: "#57",
    ctx: 222,
    report: "Recipe search finds ingredients now, and all checks pass.",
  });
const flaky = () =>
  agent("flaky-tests", "working", 11, {
    repo: "shop@flaky-tests",
    branch: "stable-order-tests",
    pr: "#219",
    ctx: 612,
    subs: 2,
    tools: ["bash: npm test -- --repeat 50", "bash: git log -p test/orders.test.ts"],
    report: "Fails 1 run in 20. It depends on the order of two timers.",
  });
const review = () =>
  agent("review-shop-212", "idle", 3, {
    repo: "shop@review-212",
    branch: "half-dozen-boxes",
    ctx: 142,
    report: "One real bug: a gift box of 6 is priced as 12.",
  });
const scout = () => sub("read-changelog", "scout", 40, "read: CHANGELOG.md", "bash: npm view stripe versions");

const queue = (): QueueItem[] => [
  { from: "docs-search", text: "merge docs#57, recipe search" },
  { text: "Dana: can the spring menu go live Thursday?" },
  { from: "review-shop-212", text: "add the new test?" },
  { text: "OZ-131: choose the refund text" },
  { text: "Pick a day for Milo's oven timer demo" },
  { text: "Approve the January flour order, 40 bags" },
];

const extra = (name: string, state: State, mins: number, ctx: number, report: string, subs = 0) =>
  agent(name, state, mins, {
    repo: `shop@${name}`,
    branch: name,
    ctx: ctx * 10 + 2,
    subs,
    report,
    tools: ["bash: pnpm build", "read: src/index.ts"],
  });

export const scenarios: { name: string; make: () => World }[] = [
  { name: "Typical", make: () => ({ cards: [checkout(), docs(), flaky(), review(), scout()], queue: queue() }) },
  { name: "One subagent", make: () => ({ cards: [scout()], queue: [] }) },
  {
    name: "Every state",
    make: () => ({
      cards: [
        checkout(),
        { ...flaky(), name: "waits-on-subs", state: "waiting", subs: 3, secs: 120 },
        { ...review(), name: "asks-you", state: "question", report: "Keep the old rounding for refunds?" },
        { ...review(), name: "needs-approval", state: "approval", report: "bash: rm -rf dist && npm publish" },
        docs(),
        review(),
        { ...review(), name: "crashed", state: "crashed", report: "Exited with code 137." },
        scout(),
      ],
      queue: [{ from: "asks-you", text: "keep the old rounding for refunds?" }, ...queue()],
    }),
  },
  {
    name: "Busy",
    make: () => ({
      cards: [
        checkout(),
        docs(),
        flaky(),
        review(),
        { ...extra("bump-stripe", "working", 2, 9, ""), model: "gpt-6.3-astra" },
        extra("menu-photos", "waiting", 4, 31, "Resizing 27 photos.", 3),
        extra("invoice-pdf", "question", 1, 44, "Letter or A4?"),
        extra("oven-timer", "idle", 95, 73, "Timer works on the test oven."),
        extra("flour-order", "working", 8, 12, "Comparing three suppliers."),
        scout(),
        sub("find-callers", "scout", 12, 'grep: "total("'),
        { ...sub("refund-text", "worker", 75, "edit: src/refund/copy.ts"), repo: "shop@refund-text", branch: "refund-text" },
      ],
      queue: [...queue(), { from: "invoice-pdf", text: "letter or A4?" }],
    }),
  },
  { name: "Only a queue", make: () => ({ cards: [], queue: queue() }) },
];

/** What the agent panes show for themselves. */
export const children: Record<string, Card[]> = {
  "shop-checkout": [sub("test-ideas", "tester", 65, "read: src/checkout/total.ts", "read: test/total.test.ts")],
  "flaky-tests": [
    { ...sub("fix-timers", "worker", 200, "bash: npm test -- --repeat 50"), repo: "shop@fix-timers", branch: "fix-timers" },
    { ...sub("fix-order", "worker", 185, "edit: test/orders.test.ts"), repo: "shop@fix-order", branch: "fix-order" },
  ],
};

/** Scripted steps for the "Typical" scenario. Each one says what just happened. */
export const events: ((w: World, peeked?: string) => string)[] = [
  (w, peeked) => {
    const c = w.cards.find((x) => x.name === "read-changelog");
    if (!c) return "read-changelog was already gone.";
    if (peeked === c.name) {
      Object.assign(c, { state: "done", secs: 0, report: "Nothing breaking between v17 and v19." });
      return "read-changelog finished, but you're peeking at it, so its card stays until you hide it.";
    }
    w.cards = w.cards.filter((x) => x !== c);
    return "read-changelog finished. The assistant has its result, so the card is gone.";
  },
  (w) => {
    set(w, "flaky-tests", "question", "Delete the 2 tests that only check timer order?");
    return "flaky-tests asked a question. The assistant hasn't handled it yet, so it isn't in the queue.";
  },
  (w) => {
    w.queue.splice(1, 0, { from: "flaky-tests", text: "delete the 2 timer-order tests?" });
    return "The assistant couldn't answer it, so it queued the question for you.";
  },
  (w) => {
    set(w, "shop-checkout", "approval", "bash: git push --force-with-lease");
    return "shop-checkout needs your approval. You answer in its pane. This is never in the queue.";
  },
  (w) => {
    set(w, "shop-checkout", "working");
    set(w, "flaky-tests", "working");
    w.queue = w.queue.filter((q) => q.from !== "flaky-tests");
    return "You approved, and answered flaky-tests in its own pane, so its question left the queue.";
  },
  (w) => {
    w.cards = w.cards.filter((x) => x.name !== "docs-search");
    w.queue = w.queue.filter((q) => q.from !== "docs-search");
    return "docs-search was merged, so the assistant closed it.";
  },
  (w) => {
    set(w, "flaky-tests", "crashed", "Exited with code 137.");
    return "flaky-tests crashed. The assistant was told right away. That was the last event: the next click starts over.";
  },
];

function set(w: World, name: string, state: State, report?: string) {
  const c = w.cards.find((x) => x.name === name);
  if (c) Object.assign(c, { state, secs: 0, ...(report && { report }) });
}
