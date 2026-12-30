// PROTOTYPE, throwaway. Three structurally different layouts for cards and queue:
//   A Boxes: the thread's layout. A grid of boxes, queue in a column beside it.
//   B Lines: one aligned line for everything.
//   C Tabs:  a strip of short tabs, details only for the one under the mouse, full-width queue.
import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Card, QueueItem, State, World } from "./data.ts";

export interface Hit {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Out {
  lines: string[];
  hits: Hit[];
}
export interface View {
  theme: Theme;
  /** Rows in the whole pane. */
  rows: number;
  /** Seconds since the prototype started. */
  t: number;
  hover?: string;
  peek?: string;
  /** Show everything instead of "+3 more". */
  expanded: boolean;
  /** What a working card's second line shows. */
  line2: "tool" | "report";
}

const looks: Record<State, [string, "accent" | "dim" | "success" | "warning" | "error", string]> = {
  working: ["●", "accent", "working"],
  waiting: ["◌", "accent", "waiting"],
  idle: ["○", "dim", "idle"],
  done: ["✓", "success", "done"],
  question: ["?", "warning", "asks"],
  approval: ["!", "warning", "approve?"],
  crashed: ["✗", "error", "crashed"],
};

const fit = (s: string, w: number) => {
  const cut = truncateToWidth(s, Math.max(0, w), "…");
  return cut + " ".repeat(Math.max(0, w - visibleWidth(cut)));
};
const ends = (l: string, r: string, w: number) => {
  const room = w - visibleWidth(r);
  return room < 4 ? fit(l, w) : fit(l, room) + r;
};
const time = (secs: number) => (secs < 60 ? `${Math.floor(secs)}s` : secs < 3600 ? `${Math.floor(secs / 60)}m` : `${Math.floor(secs / 3600)}h`);

const shift = (o: Out, dx: number, dy: number): Hit[] => o.hits.map((h) => ({ ...h, x: h.x + dx, y: h.y + dy }));
const stack = (...outs: Out[]): Out => {
  const all: Out = { lines: [], hits: [] };
  for (const o of outs) {
    all.hits.push(...shift(o, 0, all.lines.length));
    all.lines.push(...o.lines);
  }
  return all;
};
const beside = (a: Out, aw: number, sep: string, b: Out, bw: number): Out => {
  const n = Math.max(a.lines.length, b.lines.length);
  const lines = Array.from({ length: n }, (_, i) => fit(a.lines[i] ?? "", aw) + sep + fit(b.lines[i] ?? "", bw));
  return { lines, hits: [...a.hits, ...shift(b, aw + visibleWidth(sep), 0)] };
};
const line = (s: string, w: number, id?: string): Out => ({
  lines: [fit(s, w)],
  hits: id ? [{ id, x: 0, y: 0, w, h: 1 }] : [],
});

const queued = (c: Card, q: QueueItem[]) => q.findIndex((i) => i.from === c.name) + 1;

function label(c: Card, q: QueueItem[], v: View) {
  const [, color, word] = looks[c.state];
  const n = queued(c, q);
  const { theme } = v;
  return [
    v.peek === c.name ? theme.fg("accent", "↗") : "",
    n ? theme.fg("warning", `✉ #${n}`) : "",
    theme.fg(color, `${word} ${time(c.secs + v.t)}`),
  ]
    .filter(Boolean)
    .join(" ");
}

function doing(c: Card, v: View) {
  const tool = c.tools.length ? c.tools[Math.floor(v.t / 4) % c.tools.length] : undefined;
  const live = c.state === "working" && tool && (v.line2 === "tool" || !c.report);
  if (live) return v.theme.fg("muted", `▸ ${tool}`);
  const color = c.state === "approval" || c.state === "question" ? "text" : "muted";
  return v.theme.fg(color, `↳ ${c.report ?? ""}`);
}

const dot = (c: Card, v: View) => v.theme.fg(looks[c.state][1], looks[c.state][0]);
const lit = (c: Card, v: View) => v.hover === c.name || v.peek === c.name;
const name = (c: Card, v: View) => (lit(c, v) ? v.theme.fg("accent", v.theme.bold(c.name)) : v.theme.bold(c.name));
const ctx = (c: Card, v: View) =>
  c.ctx === undefined ? "" : v.theme.fg(c.ctx >= 70 ? "error" : c.ctx >= 50 ? "warning" : "dim", `${c.ctx}% ctx`);
const subs = (c: Card, v: View) => (c.subs ? v.theme.fg("accent", `⑂${c.subs}`) : "");
const chip = (s: string, color: "success" | "accent", v: View) => v.theme.bg("toolPendingBg", v.theme.fg(color, ` ${s} `));

// ---------- one line per card, used by B and by A when boxes don't fit

const facts = (c: Card, q: QueueItem[], v: View, w: number) => [
  w >= 110 && c.branch ? v.theme.fg("success", truncateToWidth(c.branch, 22, "…")) : "",
  w >= 80 && c.pr ? v.theme.fg("accent", c.pr) : "",
  subs(c, v),
  w >= 60 ? ctx(c, v) : "",
  label(c, q, v),
];

/** One line per card, with the columns on the right lined up. */
function rows(cards: Card[], q: QueueItem[], v: View, w: number, max: number): Out {
  const { theme } = v;
  const cut = !v.expanded && cards.length > max;
  const shown = cut ? cards.slice(0, max - 1) : cards;
  const table = shown.map((c) => facts(c, q, v, w));
  const widths = [0, 1, 2, 3, 4].map((i) => Math.max(0, ...table.map((r) => visibleWidth(r[i]))));
  const nameW = Math.min(24, Math.floor(w / 3));
  const out = shown.map((c, n) => {
    const right = table[n]
      .map((s, i) => (i === 0 ? fit(s, widths[i]) : " ".repeat(widths[i] - visibleWidth(s)) + s))
      .filter((_, i) => widths[i])
      .join("  ");
    const who = c.kind === "agent" ? name(c, v) : `${name(c, v)} ${theme.fg("dim", c.role ?? "")}`;
    return line(ends(` ${dot(c, v)} ${fit(who, nameW)} ${doing(c, v)}`, `  ${right} `, w), w, c.name);
  });
  const more = cards.length - shown.length;
  if (more) out.push(line(theme.fg("dim", `   +${more} more, click to show all`), w, "@expand"));
  return stack(...out);
}

// ---------- queue

function queueList(q: QueueItem[], v: View, w: number, max: number): Out {
  if (!q.length) return { lines: [], hits: [] };
  const { theme } = v;
  const cut = !v.expanded && q.length > max;
  const shown = cut ? q.slice(0, max - 1) : q;
  return stack(
    line(theme.fg("muted", `Queue ${q.length}`), w),
    ...shown.map((i, n) => {
      const who = i.from ? theme.fg(v.hover === i.from ? "accent" : "text", `${i.from}: `) : "";
      const text = theme.fg(n === 0 ? "text" : "muted", i.text);
      const s = `${theme.fg("dim", ` ${n + 1} `)} ${who}${text}`;
      return line(n === 0 ? theme.bold(s) : s, w, i.from);
    }),
    ...(cut ? [line(theme.fg("dim", `   +${q.length - shown.length} more`), w, "@expand")] : []),
  );
}

function queueLine(q: QueueItem[], v: View, w: number): Out {
  if (!q.length) return { lines: [], hits: [] };
  if (v.expanded) return queueList(q, v, w, 99);
  const [first] = q;
  const s = `${v.theme.fg("warning", `✉ ${q.length}`)} ${first.from ? `${first.from}: ` : ""}${first.text}`;
  return line(s, w, "@expand");
}

// ---------- A: boxes

function box(c: Card, q: QueueItem[], v: View, w: number): Out {
  const { theme } = v;
  const edge = (s: string) => theme.fg(lit(c, v) ? "accent" : "borderMuted", s);
  const inner = w - 4;
  const right = label(c, q, v);
  const where = c.repo && w >= 50 ? theme.fg("muted", ` (${c.repo})`) : "";
  const left = truncateToWidth(`${dot(c, v)} ${name(c, v)}${where}`, w - visibleWidth(right) - 8, "…");
  const rule = Math.max(1, w - visibleWidth(left) - visibleWidth(right) - 7);
  const stats = [subs(c, v), ctx(c, v)].filter(Boolean).join("  ");
  const branchW = inner - visibleWidth(stats) - (c.pr ? c.pr.length + 6 : 0) - 6;
  const chips = [
    c.branch ? chip(`⎇ ${truncateToWidth(c.branch, Math.max(5, branchW), "…")}`, "success", v) : "",
    c.pr ? chip(`↑ ${c.pr}`, "accent", v) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    lines: [
      `${edge("╭─")} ${left} ${edge("─".repeat(rule))} ${right} ${edge("╮")}`,
      `${edge("│")} ${fit(doing(c, v), inner)} ${edge("│")}`,
      `${edge("│")} ${ends(chips, stats, inner)} ${edge("│")}`,
      edge(`╰${"─".repeat(w - 2)}╯`),
    ],
    hits: [{ id: c.name, x: 0, y: 0, w, h: 4 }],
  };
}

function grid(items: Out[], cols: number, w: number): Out {
  const out: Out[] = [];
  for (let i = 0; i < items.length; i += cols) {
    out.push(items.slice(i, i + cols).reduce((a, b, n) => beside(a, n * w + (n - 1), " ", b, w)));
  }
  return stack(...out);
}

export function boxes(world: World, v: View, width: number): Out {
  const { cards, queue: q } = world;
  const wide = width >= 110 && q.length > 0;
  const qw = wide ? Math.min(52, Math.floor(width * 0.33)) : 0;
  const area = wide && cards.length ? width - qw - 3 : width;
  const max = Math.max(6, Math.floor(v.rows / 3));

  const cols = Math.max(1, Math.min(3, Math.floor((area + 1) / 43)));
  const w = Math.floor((area - (cols - 1)) / cols);
  const agents = cards.filter((c) => c.kind === "agent");
  const small = cards.filter((c) => c.kind === "subagent");
  const height = Math.ceil(agents.length / cols) * 4 + small.length;
  const left =
    height <= max
      ? stack(
          grid(
            agents.map((c) => box(c, q, v, w)),
            cols,
            w,
          ),
          rows(small, q, v, area, max),
        )
      : rows([...agents, ...small], q, v, area, max);

  if (!wide) return stack(left, queueLine(q, v, width));
  if (!cards.length) return queueList(q, v, width, max);
  const right = queueList(q, v, qw, Math.max(5, left.lines.length - 1));
  return beside(left, area, v.theme.fg("borderMuted", " │ "), right, qw);
}

// ---------- B: lines

export function lines(world: World, v: View, width: number): Out {
  const max = Math.max(6, Math.floor(v.rows / 4));
  const ordered = [...world.cards].sort((a, b) => Number(a.kind === "subagent") - Number(b.kind === "subagent"));
  return stack(
    rows(ordered, world.queue, v, width, max),
    width >= 110 && v.rows >= 40 ? queueList(world.queue, v, width, 4) : queueLine(world.queue, v, width),
  );
}

// ---------- C: tabs

export function tabs(world: World, v: View, width: number): Out {
  const { cards, queue: q } = world;
  const { theme } = v;
  const strip: Out = { lines: [], hits: [] };
  let text = "";
  let x = 0;
  const flush = () => {
    strip.lines.push(fit(text, width));
    text = "";
    x = 0;
  };
  const urgent = cards.find((c) => c.state === "approval") ?? cards.find((c) => c.state === "question");
  const open = cards.find((c) => c.name === v.hover) ?? cards.find((c) => c.name === v.peek) ?? urgent ?? cards[0];
  for (const c of cards) {
    const n = queued(c, q);
    const tail = [n ? theme.fg("warning", `#${n}`) : theme.fg("dim", time(c.secs + v.t)), subs(c, v)].filter(Boolean).join(" ");
    let tab = ` ${dot(c, v)} ${c.kind === "agent" ? name(c, v) : theme.fg("muted", c.name)} ${tail} `;
    if (c === open) tab = theme.bg("selectedBg", tab);
    const tw = visibleWidth(tab);
    if (x + tw > width) flush();
    strip.hits.push({ id: c.name, x, y: strip.lines.length, w: tw, h: 1 });
    text += `${tab} `;
    x += tw + 1;
  }
  if (text) flush();

  const detail = open
    ? line(
        ends(
          ` ${doing(open, v)}`,
          [
            "",
            open.repo && width >= 90 ? theme.fg("muted", open.repo) : "",
            open.branch && width >= 130 ? theme.fg("success", `⎇ ${open.branch}`) : "",
            open.pr ? theme.fg("accent", `↑ ${open.pr}`) : "",
            ctx(open, v),
            label(open, q, v),
            "",
          ]
            .filter((s, i, a) => s || i === 0 || i === a.length - 1)
            .join("  "),
          width,
        ),
        width,
        open.name,
      )
    : stack();
  return stack(strip, detail, width >= 90 ? queueList(q, v, width, 5) : queueLine(q, v, width));
}

export const variants = [
  { name: "A Boxes", draw: boxes },
  { name: "B Lines", draw: lines },
  { name: "C Tabs", draw: tabs },
];
