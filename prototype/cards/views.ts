// PROTOTYPE, throwaway. Round 2: one line per card under column headers, in three styles.
// The first round's layouts (A Boxes, B Lines, C Tabs) are in this file's git history.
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
}
export interface Style {
  name: string;
  /** Coloured backgrounds behind states, branches and PRs. */
  chips?: boolean;
  /** A titled border around the cards and the queue. */
  frame?: boolean;
  /** A bar in the state's colour at the start of each line, and every other line tinted. */
  rail?: boolean;
}
export const styles: Style[] = [{ name: "1 Chips", chips: true }, { name: "2 Framed", frame: true }, { name: "3 Rail", rail: true }];

type Fg = "accent" | "dim" | "muted" | "success" | "warning" | "error" | "text" | "borderMuted";
type Bg = "selectedBg" | "toolPendingBg" | "toolSuccessBg" | "toolErrorBg" | "customMessageBg";

const looks: Record<State, [string, Fg, Bg | undefined]> = {
  working: ["●", "accent", "selectedBg"],
  waiting: ["◌", "accent", "toolPendingBg"],
  idle: ["○", "dim", undefined],
  done: ["✓", "success", "toolSuccessBg"],
  question: ["?", "warning", "customMessageBg"],
  approval: ["!", "warning", "customMessageBg"],
  crashed: ["✗", "error", "toolErrorBg"],
};

const GAP = "  ";
const cut = (s: string, w: number) => truncateToWidth(s, Math.max(0, w), "…");
const fit = (s: string, w: number) => {
  const c = cut(s, w);
  return c + " ".repeat(Math.max(0, w - visibleWidth(c)));
};
const time = (secs: number) => (secs < 60 ? `${Math.floor(secs)}s` : secs < 3600 ? `${Math.floor(secs / 60)}m` : `${Math.floor(secs / 3600)}h`);
const widest = (lines: string[]) => Math.max(0, ...lines.map((l) => visibleWidth(l)));

/** Puts a background behind a string that already contains backgrounds of its own. */
const paint = (theme: Theme, bg: Bg, s: string) => {
  const open = theme.bg(bg, "\0").split("\0")[0];
  return theme.bg(bg, s.replace(/\x1b\[(49|0)m/g, (reset) => reset + open));
};

const shift = (hits: Hit[], dx: number, dy: number) => hits.map((h) => ({ ...h, x: h.x + dx, y: h.y + dy }));
const stack = (...outs: Out[]): Out => {
  const all: Out = { lines: [], hits: [] };
  for (const o of outs) {
    all.hits.push(...shift(o.hits, 0, all.lines.length));
    all.lines.push(...o.lines);
  }
  return all;
};
const beside = (a: Out, sep: string, b: Out): Out => {
  const aw = widest(a.lines);
  const n = Math.max(a.lines.length, b.lines.length);
  return {
    lines: Array.from({ length: n }, (_, i) => fit(a.lines[i] ?? "", aw) + sep + (b.lines[i] ?? "")),
    hits: [...a.hits, ...shift(b.hits, aw + visibleWidth(sep), 0)],
  };
};
const line = (s: string, w: number, id?: string): Out => ({ lines: [fit(s, w)], hits: id ? [{ id, x: 0, y: 0, w, h: 1 }] : [] });

function framed(o: Out, title: string, w: number, height: number, theme: Theme): Out {
  const edge = (s: string) => theme.fg("borderMuted", s);
  const body = [...o.lines, ...Array(Math.max(0, height - o.lines.length)).fill("")];
  return {
    lines: [
      `${edge("╭─")} ${theme.bold(title)} ${edge(`${"─".repeat(Math.max(0, w - visibleWidth(title) - 5))}╮`)}`,
      ...body.map((l) => `${edge("│")} ${fit(l, w - 4)} ${edge("│")}`),
      edge(`╰${"─".repeat(w - 2)}╯`),
    ],
    hits: shift(o.hits, 2, 1),
  };
}

// ---------- cards

interface Column {
  head: string;
  /** Its cells have a space inside their background, so the header needs one too. */
  chip?: boolean;
  cell: (c: Card) => string;
  max: number;
}

function columns(q: QueueItem[], v: View, style: Style): Column[] {
  const { theme } = v;
  const chip = (s: string, fg: Fg, bg: Bg = "toolPendingBg") => (style.chips ? theme.bg(bg, theme.fg(fg, ` ${s} `)) : theme.fg(fg, s));
  return [
    {
      head: "Name",
      max: 30,
      cell: (c) => {
        const n = v.peek === c.name || v.hover === c.name ? theme.fg("accent", c.name) : c.name;
        return theme.bold(n) + (c.role ? theme.fg("dim", ` ${c.role}`) : "");
      },
    },
    {
      head: "State",
      chip: style.chips,
      max: 20,
      cell: (c) => {
        const [sign, fg, bg] = looks[c.state];
        const s = `${sign} ${c.state.padEnd(8)} ${time(c.secs + v.t).padStart(3)}`;
        return bg ? chip(s, fg, bg) : style.chips ? theme.fg(fg, ` ${s} `) : theme.fg(fg, s);
      },
    },
    {
      head: "Latest",
      max: 62,
      cell: (c) => {
        if (c.report) return theme.fg(c.state === "idle" ? "muted" : "text", c.report);
        return theme.fg("dim", c.tools.length ? c.tools[Math.floor(v.t / 4) % c.tools.length] : "");
      },
    },
    { head: "Worktree", max: 22, cell: (c) => theme.fg("muted", c.repo ?? "") },
    { head: "Branch", chip: style.chips, max: 26, cell: (c) => (c.branch ? chip(`⎇ ${c.branch}`, "success") : "") },
    { head: "PR", chip: style.chips, max: 8, cell: (c) => (c.pr ? chip(c.pr, "accent") : "") },
    { head: "Subs", max: 4, cell: (c) => (c.subs ? theme.fg("accent", String(c.subs)) : "") },
    {
      head: "Context",
      max: 10,
      cell: (c) => {
        if (c.ctx === undefined) return "";
        const fg = c.ctx >= 70 ? "error" : c.ctx >= 50 ? "warning" : "muted";
        const full = Math.ceil(c.ctx / 20);
        return `${theme.fg(fg, "▰".repeat(full))}${theme.fg("dim", "▱".repeat(5 - full))} ${theme.fg(fg, `${c.ctx}%`.padStart(3))}`;
      },
    },
    { head: "Model", max: 16, cell: (c) => theme.fg("muted", c.model.replace(/^claude-/, "")) },
    {
      head: "Queue",
      max: 5,
      cell: (c) => {
        const n = q.findIndex((i) => i.from === c.name) + 1;
        return n ? theme.fg("warning", `#${n}`) : "";
      },
    },
  ];
}

/** Columns that are only shown if there is room, most useful first. The rest always stay. */
const optional = ["PR", "Context", "Branch", "Worktree", "Subs"];
/** Joins one line's cells. A chip already has a space inside, so it needs a smaller gap. */
const join = (cols: { chip?: boolean }[], cells: string[]) =>
  cells.map((s, i) => (i === 0 ? "" : cols[i].chip || cols[i - 1].chip ? " " : GAP) + s).join("");
const LATEST = 24;

function table(cards: Card[], q: QueueItem[], v: View, style: Style, room: number, max: number): Out & { full: number } {
  const { theme } = v;
  const hidden = !v.expanded && cards.length > max ? cards.length - max + 1 : 0;
  const shown = hidden ? cards.slice(0, -hidden) : cards;
  let cols = columns(q, v, style)
    .map((c) => {
      const cells = cards.map((card) => cut(c.cell(card), c.max));
      return { ...c, cells, w: Math.max(visibleWidth(c.head), widest(cells)), used: cells.some((s) => visibleWidth(s)) };
    })
    .filter((c) => c.used);
  const lead = style.rail ? 2 : 0;
  const need = (cs: typeof cols) =>
    lead + visibleWidth(join(cs, cs.map((c) => " ".repeat(c.head === "Latest" ? Math.min(c.w, LATEST) : c.w))));
  const full = need(cols);
  const all = cols;
  const keep = new Set(all.map((c) => c.head).filter((h) => !optional.includes(h)));
  for (const head of optional) {
    if (need(all.filter((c) => keep.has(c.head) || c.head === head)) <= room) keep.add(head);
  }
  cols = all.filter((c) => keep.has(c.head));
  const latest = cols.find((c) => c.head === "Latest");
  if (latest) latest.w = Math.max(6, Math.min(latest.w, room - need(cols) + Math.min(latest.w, LATEST)));

  const w = Math.min(room, lead + visibleWidth(join(cols, cols.map((c) => " ".repeat(c.w)))));
  const out = [line(" ".repeat(lead) + theme.fg("dim", join(cols, cols.map((c) => fit((c.chip ? " " : "") + c.head, c.w)))), w)];
  shown.forEach((c, n) => {
    const bar = style.rail ? `${theme.fg(looks[c.state][1], "▌")} ` : "";
    const s = fit(bar + join(cols, cols.map((col) => fit(col.cells[n], col.w))), w);
    const bg = v.peek === c.name ? "selectedBg" : v.hover === c.name ? "toolPendingBg" : style.rail && n % 2 === 0 ? "toolPendingBg" : undefined;
    out.push(line(bg ? paint(theme, bg, s) : s, w, c.name));
  });
  if (hidden) out.push(line(" ".repeat(lead) + theme.fg("dim", `+${hidden} more, click to show all`), w, "@expand"));
  return { ...stack(...out), full };
}

// ---------- queue

function queueColumn(q: QueueItem[], v: View, w: number, max: number, header: boolean): Out {
  const { theme } = v;
  const hidden = !v.expanded && q.length > max ? q.length - max + 1 : 0;
  const shown = hidden ? q.slice(0, -hidden) : q;
  return stack(
    ...(header ? [line(theme.fg("dim", `Queue ${q.length}`), w)] : []),
    ...shown.map((i, n) => {
      const who = i.from ? theme.fg(v.hover === i.from ? "accent" : "text", `${i.from}: `) : "";
      const s = `${theme.fg(n === 0 ? "warning" : "dim", `${n + 1}`)}  ${who}${theme.fg(n === 0 ? "text" : "muted", i.text)}`;
      return line(n === 0 ? theme.bold(s) : s, w, i.from);
    }),
    ...(hidden ? [line(theme.fg("dim", `+${hidden} more, click to show all`), w, "@expand")] : []),
  );
}

function queueLine(q: QueueItem[], v: View, w: number): Out {
  const [first] = q;
  const from = first.from ? v.theme.bold(`${first.from}: `) : "";
  return line(`${v.theme.fg("warning", `Queue ${q.length}`)}  ${from}${first.text}`, w, "@expand");
}

// ---------- both

const WIDE = 150;

export function draw({ cards, queue: q }: World, v: View, width: number, style: Style): Out {
  const ordered = [...cards.filter((c) => c.kind === "agent"), ...cards.filter((c) => c.kind === "subagent")];
  const max = Math.max(5, Math.floor(v.rows / 3) - (style.frame ? 3 : 1));
  const pad = style.frame ? 4 : 0;
  const { theme } = v;
  const agents = cards.filter((c) => c.kind === "agent").length;
  const subs = cards.length - agents;
  const title = [agents && `${agents} agent${agents > 1 ? "s" : ""}`, subs && `${subs} subagent${subs > 1 ? "s" : ""}`].filter(Boolean).join(", ");

  const side = q.length > 0 && (width >= WIDE || !cards.length);
  if (!side) {
    const t = cards.length ? table(ordered, q, v, style, width - pad, max) : undefined;
    const left = t && style.frame ? framed(t, title, widest(t.lines) + 4, 0, theme) : t;
    const below = !q.length ? [] : [v.expanded ? queueColumn(q, v, width, 99, true) : queueLine(q, v, width)];
    return stack(...(left ? [left] : []), ...below);
  }

  const natural = widest(queueColumn(q, v, 200, 99, true).lines.map((l) => l.trimEnd())) || 0;
  const texts = q.map((i, n) => `${n + 1}  ${i.from ? `${i.from}: ` : ""}${i.text}`);
  const want = Math.min(natural, widest(texts));
  if (!cards.length) {
    const qw = Math.min(width - pad, want);
    const o = queueColumn(q, v, qw, max, !style.frame);
    return style.frame ? framed(o, `Queue ${q.length}`, qw + 4, 0, theme) : o;
  }
  // The queue takes what the table can spare, so the table keeps all its columns as long as possible.
  const sep = style.frame ? " " : theme.fg("borderMuted", "  │  ");
  const spare = width - pad * 2 - visibleWidth(sep);
  const qw = Math.min(want, Math.max(30, spare - table(ordered, q, v, style, 9999, max).full));
  const t = table(ordered, q, v, style, spare - qw, max);
  const list = queueColumn(q, v, qw, Math.max(7, t.lines.length - (style.frame ? 0 : 1)), !style.frame);
  if (!style.frame) {
    const n = Math.max(t.lines.length, list.lines.length);
    return beside(t, sep, { lines: Array.from({ length: n }, (_, i) => list.lines[i] ?? ""), hits: list.hits });
  }
  const height = Math.max(t.lines.length, list.lines.length);
  return beside(framed(t, title, widest(t.lines) + 4, height, theme), sep, framed(list, `Queue ${q.length}`, qw + 4, height, theme));
}
