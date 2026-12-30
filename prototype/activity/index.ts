// PROTOTYPE, throwaway. Question: can the assistant's tool calls move from the chat to an Activity panel, and how should that look and behave?
// Three versions, switchable from the bar above the editor. It starts with the choices that won. Pi, its chat and the tool calls are real. The model is a script.
import { type ExtensionAPI, type ExtensionContext, type Theme, ToolExecutionComponent, type ToolRenderers } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type OverlayOptions,
  type TUI,
  type TuiMouseEvent,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { registerOven, scenarios } from "./oven.ts";

type Call = { kind: "call"; id: string; name: string; args: any; state: "running" | "ok" | "failed"; from: number; ms?: number; out: string; open: boolean };
type Thought = { kind: "thought"; id: string; text: string };
/** Everything between two messages to this pi, from the user or a report. */
type Run = { items: (Call | Thought)[]; from: number; to?: number; writing?: boolean };
type Hit = { y: number; h: number; call: Call };

const options = {
  version: ["A: blocks", "B: lines", "C: working line only"],
  opens: ["at once", "after 2s"],
  closes: ["when it writes to me", "at the end", "3s after the end", "at my next message"],
  leaves: ["nothing until ctrl+o", "one line"],
};
type Option = keyof typeof options;

const secs = (ms: number) => (ms < 9950 ? `${(ms / 1000).toFixed(1)}s` : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`);
const title = (c: Call) => (c.name === "bash" ? `$ ${c.args.command ?? ""}` : `${c.name} ${c.args.path ?? JSON.stringify(c.args)}`);
const isCall = (i: Call | Thought): i is Call => i.kind === "call";
const nothing: Component = { render: () => [], invalidate() {} };

export default function (pi: ExtensionAPI) {
  registerOven(pi);

  const pick: Record<Option, number> = { version: 1, opens: 0, closes: 0, leaves: 1 };
  const runs: Run[] = [];
  const calls = new Map<string, Call>();
  /** Pi's own block for every call, live or resumed. The panel shows them, and so does the chat after ctrl+o. */
  const blockOf = new Map<string, ToolExecutionComponent>();
  let shown: Run | undefined;
  /** Undefined follows the rules. ctrl+\ overrides them. */
  let manual: "open" | "closed" | undefined;
  let scroll = 0;
  let total = 0;
  let hover: string | undefined;
  let tui: TUI | undefined;
  let toolsInChat = () => false;
  const draw = () => tui?.requestRender();

  /** Pi's own setting, toggled with ctrl+t. */
  const thinkingInChat = () => !pi.getSettings().hideThinkingBlock;

  const latest = () => runs.at(-1);
  const busy = () => latest() !== undefined && latest()!.to === undefined;
  const visible = () => {
    const run = shown ?? latest();
    // After ctrl+o the chat shows the tool calls itself.
    if (!run?.items.some(isCall) || toolsInChat()) return false;
    if (manual) return manual === "open";
    if (pick.version === 2) return false;
    if (pick.opens === 1 && Date.now() - run.from < 2000 && !run.to) return false;
    if (pick.opens === 1 && run.to && run.to - run.from < 2000) return false;
    if (!run.to) return !(pick.closes === 0 && run.writing);
    return pick.closes === 3 || (pick.closes === 2 && Date.now() - run.to < 3000);
  };

  // --- Collecting what happened -------------------------------------------------------------------------------------

  const startRun = (at: number) => {
    const previous = latest();
    if (previous) previous.to ??= at;
    runs.push({ items: [], from: at });
    shown = undefined;
    scroll = 0;
    if (manual === "open") manual = undefined;
  };
  const addAssistant = (message: any) => {
    const run = latest();
    if (!run) return;
    run.writing = message.content.at(-1)?.type === "text";
    message.content.forEach((c: any, i: number) => {
      if (c.type === "thinking" && c.thinking.trim()) {
        const id = `${message.timestamp}:${i}`;
        const known = run.items.find((x): x is Thought => x.id === id);
        if (known) known.text = c.thinking;
        else run.items.push({ kind: "thought", id, text: c.thinking });
      }
      if (c.type === "toolCall") {
        const known = calls.get(c.id);
        if (known) known.args = c.arguments;
        else {
          const call: Call = { kind: "call", id: c.id, name: c.name, args: c.arguments, state: "running", from: Date.now(), out: "", open: false };
          calls.set(c.id, call);
          run.items.push(call);
        }
      }
    });
  };

  // --- Hiding tool calls in the chat ----------------------------------------------------------------------------------
  // Pi still calls these renderers for every tool call, also when a pi session is resumed. So they feed the panel too.

  const inChat = (id: string, theme: Theme, context: { expanded: boolean }): Component & { context: { expanded: boolean } } => ({
    context,
    invalidate() {},
    render(width) {
      if (this.context.expanded) return blockOf.get(id)!.render(width).slice(1);
      const run = runs.find((r) => r.items.find(isCall)?.id === id);
      if (pick.leaves === 0 || !run?.to) return [];
      const all = run.items.filter(isCall);
      const failed = all.filter((c) => c.state === "failed").length;
      const text = ` ${all.length} tool ${all.length === 1 ? "call" : "calls"} · ${secs(run.to - run.from)}`;
      return [truncateToWidth(theme.fg("dim", text) + (failed ? theme.fg("error", ` · ${failed} failed`) : ""), width)];
    },
    handleMouse(e) {
      if (e.type !== "click" || this.context.expanded) return undefined;
      const run = runs.find((r) => r.items.find(isCall)?.id === id);
      const same = visible() && (shown ?? latest()) === run;
      shown = run;
      scroll = 0;
      manual = same ? "closed" : "open";
      return { handled: true };
    },
  });

  pi.registerToolRenderer((name, next) => {
    const original: ToolRenderers | undefined = next();
    return {
      renderShell: "self",
      renderCall(args, theme, context) {
        const id = context.toolCallId;
        let block = blockOf.get(id);
        if (!block) blockOf.set(id, (block = new ToolExecutionComponent(name, id, args, { showImages: false }, original, { requestRender: draw } as TUI, context.cwd)));
        block.updateArgs(args);
        if (context.argsComplete) block.setArgsComplete();
        if (context.executionStarted) block.markExecutionStarted();
        const line = (context.lastComponent as ReturnType<typeof inChat> | undefined) ?? inChat(id, theme, context);
        if (line.context.expanded !== context.expanded) block.setExpanded(context.expanded);
        line.context = context;
        return line;
      },
      renderResult(result, { isPartial }, _theme, context) {
        blockOf.get(context.toolCallId)?.updateResult({ ...result, isError: context.isError, durationMs: context.durationMs }, isPartial);
        const call = calls.get(context.toolCallId);
        if (call) {
          call.out = result.content.map((c: any) => c.text ?? "").join("");
          if (!isPartial) {
            call.state = context.isError ? "failed" : "ok";
            call.ms ??= context.durationMs ?? Date.now() - call.from;
          }
        }
        return nothing;
      },
    };
  });

  // --- The panel ------------------------------------------------------------------------------------------------------

  const blocks = (run: Run, width: number, theme: Theme) => {
    const lines: string[] = [];
    const hits: Hit[] = [];
    for (const item of run.items) {
      if (item.kind === "thought") {
        if (thinkingInChat()) continue;
        lines.push("", ...wrapTextWithAnsi(theme.italic(theme.fg("thinkingText", item.text)), width - 2).map((l) => ` ${l}`));
      } else if (blockOf.has(item.id)) {
        const block = blockOf.get(item.id)!;
        const own = block.render(width);
        hits.push({ y: lines.length, h: own.length, call: item });
        for (const l of own) lines.push(l);
      }
    }
    if (lines[0] === "") {
      lines.shift();
      for (const h of hits) h.y--;
    }
    return { lines, hits };
  };

  const list = (run: Run, width: number, theme: Theme) => {
    const lines: string[] = [];
    const hits: Hit[] = [];
    for (const item of run.items) {
      if (item.kind === "thought") {
        if (!thinkingInChat()) lines.push(truncateToWidth(`  ${theme.italic(theme.fg("thinkingText", item.text.replaceAll("\n", " ")))}`, width));
        continue;
      }
      const c = item;
      const sign = c.state === "running" ? theme.fg("accent", "●") : c.state === "ok" ? theme.fg("success", "✓") : theme.fg("error", "✗");
      const time = theme.fg("dim", secs(c.ms ?? Date.now() - c.from));
      const name = truncateToWidth(title(c).split("\n")[0], width - visibleWidth(time) - 4);
      const y = lines.length;
      const text = hover === c.id ? theme.fg("accent", name) : c.state === "running" ? theme.bold(name) : theme.fg("muted", name);
      lines.push(`${sign} ${text}${" ".repeat(Math.max(1, width - 2 - visibleWidth(name) - visibleWidth(time)))}${time}`);
      if (c.open && blockOf.has(c.id)) {
        for (const l of blockOf.get(c.id)!.render(width - 2).slice(2)) lines.push(`  ${l}`);
      } else if (c.state !== "ok") {
        const tail = c.out.trimEnd().split("\n").filter((l) => l.trim());
        for (const l of tail.slice(-3)) lines.push(truncateToWidth(theme.fg("dim", `  │ ${l}`), width));
      }
      hits.push({ y, h: lines.length - y, call: c });
    }
    return { lines, hits };
  };

  const panel = (theme: Theme): Component => {
    let hits: Hit[] = [];
    let max = 0;
    const at = (e: TuiMouseEvent) => hits.find((h) => e.y - 1 >= h.y && e.y - 1 < h.y + h.h);
    return {
      invalidate() {
        for (const block of blockOf.values()) block.invalidate();
      },
      render(width) {
        const run = shown ?? latest();
        if (!run) return [];
        const inner = width - 4;
        const all = (pick.version === 1 ? list : blocks)(run, inner, theme);
        const room = Math.max(3, Math.floor((tui?.terminal.rows ?? 40) * 0.5) - 2);
        // New lines at the bottom don't move what the user scrolled up to.
        if (scroll) scroll += Math.max(0, all.lines.length - total);
        total = all.lines.length;
        max = Math.max(0, total - room);
        scroll = Math.min(scroll, max);
        const top = max - scroll;
        const rows = all.lines.slice(top, top + room);
        hits = all.hits.map((h) => ({ ...h, y: h.y - top }));
        const edge = (s: string) => theme.fg("borderAccent", s);
        const failed = run.items.filter((i) => isCall(i) && i.state === "failed").length;
        const head = ` Activity · ${run.to ? `done in ${secs(run.to - run.from)}` : `working ${Math.round((Date.now() - run.from) / 1000)}s`}${failed ? ` · ${failed} failed` : ""} `;
        const above = top > 0 ? ` ↑ ${top} more ` : "";
        const foot = truncateToWidth(` ctrl+\\ to close · click ${pick.version === 1 ? "a line" : "a block"} to expand${scroll ? ` · ↓ ${scroll} more` : ""} `, width - 4);
        return [
          edge("╭─") + theme.fg("muted", head) + edge("─".repeat(Math.max(0, width - 4 - visibleWidth(head) - visibleWidth(above)))) + theme.fg("dim", above) + edge("─╮"),
          ...rows.map((l) => `${edge("│")} ${l}${" ".repeat(Math.max(0, inner - visibleWidth(l)))} ${edge("│")}`),
          edge("╰─") + theme.fg("dim", foot) + edge(`${"─".repeat(Math.max(0, width - 4 - visibleWidth(foot)))}─╯`),
        ];
      },
      handleMouse(e) {
        if (e.type === "wheel") {
          scroll = Math.max(0, Math.min(max, scroll - (e.wheelDelta ?? 0)));
          return { handled: true };
        }
        const hit = at(e);
        if (e.type === "move") {
          const id = hit?.call.id;
          if (id === hover) return undefined;
          hover = id;
          return { handled: true, render: true };
        }
        if (e.type === "press" && hit) return { handled: true };
        if (e.type !== "click" || !hit) return undefined;
        hit.call.open = !hit.call.open;
        blockOf.get(hit.call.id)?.setExpanded(hit.call.open);
        return { handled: true };
      },
    };
  };

  // --- The prototype's own bar ----------------------------------------------------------------------------------------

  const bar = (theme: Theme): Component => {
    let hits: { id: string; x: number; y: number; w: number }[] = [];
    let over: string | undefined;
    const labels: Record<Option, string> = { version: "", opens: "Opens", closes: "Closes", leaves: "Leaves in the chat" };
    return {
      invalidate() {},
      render(width) {
        hits = [];
        const rows = [theme.bold(theme.fg("warning", "PROTOTYPE "))];
        const button = (id: string, label: string) => {
          if (visibleWidth(rows.at(-1)!) + visibleWidth(label) + 2 > width) rows.push("          ");
          hits.push({ id, x: visibleWidth(rows.at(-1)!), y: rows.length - 1, w: visibleWidth(label) + 2 });
          rows[rows.length - 1] += `${theme.bg("selectedBg", theme.fg(over === id ? "accent" : "text", ` ${label} `))} `;
        };
        for (const o of Object.keys(options) as Option[]) button(o, `${labels[o] ? `${labels[o]}: ` : ""}${options[o][pick[o]]}`);
        rows[rows.length - 1] += theme.fg("muted", `Thinking (ctrl+t): ${thinkingInChat() ? "in the chat" : "in the panel"}`);
        rows.push("Run       ");
        scenarios.forEach((s, i) => button(`run${i}`, s.name));
        return rows.map((r) => truncateToWidth(r, width));
      },
      handleMouse(e) {
        const id = hits.find((h) => e.y === h.y && e.x >= h.x && e.x < h.x + h.w)?.id;
        if (e.type === "move" && id !== over) {
          over = id;
          return { handled: true, render: true };
        }
        if (e.type === "press" && id) return { handled: true };
        if (e.type !== "click" || !id) return undefined;
        if (id.startsWith("run")) {
          if (!busy()) pi.sendUserMessage(scenarios[Number(id.slice(3))].prompt);
        } else {
          pick[id as Option] = (pick[id as Option] + 1) % options[id as Option].length;
          manual = undefined;
        }
        return { handled: true };
      },
    };
  };

  // --- Wiring ---------------------------------------------------------------------------------------------------------

  let timer: ReturnType<typeof setInterval> | undefined;

  const workingLine = (ctx: ExtensionContext) => {
    const run = latest();
    const all = run?.items.filter(isCall) ?? [];
    const now = all.findLast((c) => c.state === "running");
    const text = pick.version !== 2 && visible() ? undefined : [`Working ${Math.round((Date.now() - (run?.from ?? Date.now())) / 1000)}s`, all.length ? `${all.length} ${all.length === 1 ? "call" : "calls"}` : "", now ? title(now).split("\n")[0].slice(0, 70) : "", all.length ? "ctrl+\\ to look" : ""].filter(Boolean).join(" · ");
    ctx.ui.setWorkingMessage(text);
  };

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // A resumed pi session: rebuild the finished stretches of work from its messages.
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "message") continue;
      const m = entry.message as any;
      if (m.role === "user") startRun(m.timestamp);
      if (m.role === "assistant") addAssistant(m);
      const call = m.role === "toolResult" ? calls.get(m.toolCallId) : undefined;
      if (call) Object.assign(call, { state: m.isError ? "failed" : "ok", ms: m.durationMs ?? 0, out: m.content.map((c: any) => c.text ?? "").join("") });
      if (latest()) latest()!.to = m.timestamp;
    }
    ctx.ui.setHiddenThinkingLabel("");
    toolsInChat = () => ctx.ui.getToolsExpanded();
    ctx.ui.setWidget("prototype-bar", (t, theme) => {
      tui = t;
      return bar(theme);
    });
    void ctx.ui.custom((_t, theme) => panel(theme), {
      overlay: true,
      overlayOptions: { anchor: "top-right", width: "50%", minWidth: 64, margin: { top: 1, right: 2 }, nonCapturing: true, visible } satisfies OverlayOptions,
    });
    timer = setInterval(() => {
      if (busy()) workingLine(ctx);
      if (busy() || Date.now() - (latest()?.to ?? 0) < 4000) draw();
    }, 250);
  });

  pi.registerShortcut("ctrl+\\", {
    description: "Show or hide the Activity panel",
    handler: () => {
      manual = visible() ? "closed" : "open";
      shown = undefined;
      scroll = 0;
      draw();
    },
  });

  pi.on("message_start", (event) => {
    if (event.message.role === "user" || event.message.role === "custom") startRun(event.message.timestamp);
  });
  pi.on("message_update", (event) => addAssistant(event.message));
  pi.on("message_end", (event) => {
    if (event.message.role === "assistant") addAssistant(event.message);
  });
  pi.on("tool_execution_start", (event) => {
    const call = calls.get(event.toolCallId);
    if (call) call.from = Date.now();
  });
  pi.on("agent_settled", () => {
    const run = latest();
    if (run) run.to = Date.now();
    draw();
  });
  pi.on("session_shutdown", () => clearInterval(timer));
}
