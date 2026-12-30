// PROTOTYPE, throwaway. Question: how should the cards and queue look and behave under the editor?
// Three layouts, switchable from the bar above the editor. The data is fake. The panes and clicks are real.
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { fileURLToPath } from "node:url";
import { children, events, scenarios, type World } from "./data.ts";
import { Peeks } from "./peek.ts";
import { type Hit, type View, variants } from "./views.ts";

const name = process.env.CARDS_PROTOTYPE ?? "assistant";
const dir = process.env.CARDS_PROTOTYPE_DIR ?? "/tmp/pi-cards-prototype";
const main = name === "assistant";

export default function (pi: ExtensionAPI) {
  const peeks = new Peeks(dir, name, fileURLToPath(import.meta.url));
  let variant = 0;
  let scenario = 0;
  let step = 0;
  let world: World = main ? scenarios[0].make() : { cards: children[name] ?? [], queue: [] };
  let started = Date.now();
  let note = "Click a card to peek at it, and again to hide it. Resize the pane to see the narrow layouts.";
  let hover: string | undefined;
  let expanded = false;
  let line2: View["line2"] = "tool";
  let takeFocus = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  /** One click at a time, so quick clicks can't overlap. */
  let turn = Promise.resolve();

  const reset = (n: number) => {
    scenario = (n + scenarios.length) % scenarios.length;
    world = scenarios[scenario].make();
    started = Date.now();
    step = 0;
  };

  const sweep = async () => {
    for (const name of await peeks.sweep()) {
      const c = world.cards.find((x) => x.name === name);
      if (c) Object.assign(c, { state: "crashed", secs: -(Date.now() - started) / 1000, report: "Its pane was closed. Click to reopen it." });
    }
  };

  const act = async (id: string, columns: number, ctx: ExtensionContext) => {
    if (id === "@expand") expanded = !expanded;
    else if (id === "@v-") variant = (variant + variants.length - 1) % variants.length;
    else if (id === "@v+") variant = (variant + 1) % variants.length;
    else if (id === "@s-") reset(scenario - 1);
    else if (id === "@s+") reset(scenario + 1);
    else if (id === "@line2") line2 = line2 === "tool" ? "report" : "tool";
    else if (id === "@focus") takeFocus = !takeFocus;
    else if (id === "@next") {
      if (scenario !== 0 || step >= events.length) reset(0);
      const elapsed = (Date.now() - started) / 1000;
      const before = new Map(world.cards.map((c) => [c, c.secs]));
      note = events[step++](world, peeks.current);
      // An event that restarts a card's clock counts from now, not from when the prototype started.
      for (const c of world.cards) if (before.get(c) !== c.secs) c.secs = -elapsed;
    } else {
      try {
        await sweep();
        const card = world.cards.find((c) => c.name === id);
        if (card?.state === "crashed") Object.assign(card, { state: card.tools.length ? "working" : "idle", secs: -(Date.now() - started) / 1000 });
        const hiding = peeks.current;
        await peeks.toggle(id, columns, takeFocus);
        const finished = world.cards.find((c) => c.name === hiding);
        if (finished?.kind === "subagent" && finished.state === "done") world.cards = world.cards.filter((c) => c !== finished);
      } catch (error) {
        ctx.ui.notify(String(error), "error");
      }
    }
  };

  const clickable = (tui: any, ctx: ExtensionContext, draw: (width: number) => { lines: string[]; hits: Hit[] }): Component => {
    let hits: Hit[] = [];
    return {
      render(width) {
        const out = draw(width);
        hits = out.hits;
        return out.lines.map((l) => truncateToWidth(l, width));
      },
      handleMouse(e: TuiMouseEvent) {
        const id = hits.find((h) => e.x >= h.x && e.x < h.x + h.w && e.y >= h.y && e.y < h.y + h.h)?.id;
        if (e.type === "move" && id !== hover) {
          hover = id;
          return { handled: true, render: true };
        }
        if (e.type === "press" && id) return { handled: true };
        if (e.type === "click" && id) {
          turn = turn.then(() => act(id, tui.terminal.columns, ctx)).then(() => tui.requestRender());
          return { handled: true };
        }
        return undefined;
      },
      invalidate() {},
    };
  };

  const bar = (theme: Theme) => (width: number) => {
    const hits: Hit[] = [];
    let text = theme.bold(theme.fg("warning", "PROTOTYPE "));
    const button = (id: string, label: string) => {
      hits.push({ id, x: visibleWidth(text), y: 0, w: visibleWidth(label) + 2, h: 1 });
      text += theme.bg("selectedBg", theme.fg(hover === id ? "accent" : "text", ` ${label} `));
    };
    button("@v-", "‹");
    text += theme.bold(` ${variants[variant].name} `);
    button("@v+", "›");
    text += "  ";
    button("@s-", "‹");
    text += ` ${scenarios[scenario].name} `;
    button("@s+", "›");
    text += "  ";
    button("@next", "Next event");
    text += "  ";
    button("@line2", `2nd line: ${line2 === "tool" ? "tool call" : "last report"}`);
    text += "  ";
    button("@focus", `Peek ${takeFocus ? "takes" : "leaves"} focus`);
    return { lines: [text, theme.fg("muted", `          ${note}`)].map((l) => truncateToWidth(l, width)), hits };
  };

  pi.on("session_start", async (_event, ctx) => {
    if (!ctx.hasUI) return;
    if (main) ctx.ui.setWidget("prototype-bar", (tui, theme) => clickable(tui, ctx, bar(theme)));
    ctx.ui.setWidget(
      "cards",
      (tui, theme) => {
        timer = setInterval(() => {
          turn = turn.then(sweep).catch(() => {});
          tui.requestRender();
        }, 1000);
        return clickable(tui, ctx, (width) =>
          variants[variant].draw(
            world,
            {
              theme,
              rows: tui.terminal.rows,
              t: (Date.now() - started) / 1000,
              hover,
              peek: peeks.current,
              expanded,
              line2,
            },
            width,
          ),
        );
      },
      { placement: "belowEditor" },
    );
    // Hidden panes outlive a closed tab, so each one quits when its starter is gone.
    const starter = Number(process.env.CARDS_PROTOTYPE_PID);
    if (starter)
      setInterval(() => {
        try {
          process.kill(starter, 0);
        } catch {
          process.exit(0);
        }
      }, 2000);
    for (const c of world.cards) await peeks.start(c.name).catch((e) => ctx.ui.notify(String(e), "error"));
  });

  // Nothing here talks to a model.
  pi.on("input", (_event, ctx) => {
    ctx.ui.notify("Prototype: typed text goes nowhere, and no model runs.", "info");
    return { action: "handled" };
  });

  pi.on("session_shutdown", async () => {
    clearInterval(timer);
    await peeks.closeAll();
  });
}
