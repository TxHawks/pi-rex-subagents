// PROTOTYPE, throwaway. Real hidden rex panes, shown beside the starter and hidden again.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { writeSession } from "./transcripts.ts";

const run = promisify(execFile);
const me = process.env.REX_BLOCK ?? "";

async function rex(method: string, args: object = {}): Promise<any> {
  const { stdout } = await run("rex", ["api", "call", "-s", me, method, JSON.stringify(args)]);
  return stdout ? JSON.parse(stdout) : undefined;
}

export const places = ["auto", "right", "left", "bottom", "top", "tab", "float"] as const;
export type Place = (typeof places)[number];

export class Peeks {
  private shown?: Place;
  private blocks = new Map<string, string>();
  constructor(
    private dir: string,
    private starter: string,
    private extension: string,
  ) {}

  private file(starter = this.starter) {
    return join(this.dir, `peek-${starter}`);
  }

  /** The peeked card's name. Kept in a file so that hiding an agent can also hide what it is peeking at. */
  get current(): string | undefined {
    return existsSync(this.file()) ? readFileSync(this.file(), "utf8").split(" ")[0] : undefined;
  }

  async start(name: string): Promise<string> {
    const known = this.blocks.get(name);
    if (known) return known;
    const session = writeSession(this.dir, name);
    const { block_id } = await rex("session.new_block", {
      flavor: "com.superlogical.terminal.shell",
      label: name,
      options: {
        cwd: this.dir,
        command: ["env", "-u", "OSC7577_TOKEN", process.execPath, process.argv[1], "--session", session, "--no-approve", "-e", this.extension],
        env: { CARDS_PROTOTYPE: name, CARDS_PROTOTYPE_DIR: this.dir, CARDS_PROTOTYPE_PID: String(process.pid) },
        size: { columns: 90, rows: 50 },
      },
    });
    this.blocks.set(name, block_id);
    return block_id;
  }

  /** Forgets panes that no longer exist, and returns their names. The user can close a peek like any other pane. */
  async sweep(): Promise<string[]> {
    const { blocks } = await rex("session.list_blocks");
    const alive = new Set(blocks.map((b: { block_id: string }) => b.block_id));
    // rex may also have hidden it without us.
    const peeked = this.current && this.blocks.get(this.current);
    if (blocks.some((b: any) => b.block_id === peeked && b.placement === "detached")) rmSync(this.file(), { force: true });
    const gone = [...this.blocks].filter(([, block]) => !alive.has(block)).map(([name]) => name);
    for (const name of gone) {
      if (this.current === name) rmSync(this.file(), { force: true });
      this.blocks.delete(name);
    }
    return gone;
  }

  async toggle(name: string, columns: number, wanted: Place) {
    const before = this.current;
    if (before === name) return this.hide();
    const place = wanted === "auto" ? (columns >= 140 ? "right" : "bottom") : wanted;
    const block = await this.start(name);
    const inPlace = this.shown === place || wanted === "auto";
    if (before && (place === "tab" || !inPlace)) await this.hide();
    const old = this.current && this.blocks.get(this.current);
    if (old) {
      // Replacing a peek: split the old one, then hide it, so the starter's own size never changes.
      await rex("session.move_block", { block_id: block, anchor_block_id: old });
      await this.detach(before!, old);
    } else {
      await this.show(name, block, place);
      this.shown = place;
    }
    writeFileSync(this.file(), `${name} ${block}`);
  }

  private async show(name: string, block: string, place: Place) {
    if (place === "tab") {
      // rex can't put an existing pane into a new tab, so open one with a placeholder, move the pane there and close the placeholder.
      const { block_ids } = await rex("session.new_window", {
        window_label: name,
        layout: { block: { flavor: "com.superlogical.terminal.shell", options: { command: ["sleep", "60"] } } },
      });
      await rex("session.move_block", { block_id: block, anchor_block_id: block_ids[0] });
      await rex("block.close", { block_id: block_ids[0] });
      return;
    }
    const direction = place === "top" || place === "bottom" ? "vertical" : "horizontal";
    const side = place === "left" || place === "top" ? "before" : "after";
    const area = place === "float" ? await this.area() : undefined;
    await rex("session.move_block", { block_id: block, anchor_block_id: me, direction, side });
    if (area) {
      // Over the starter's chat, leaving the editor and the cards uncovered.
      const [x, y, w, h] = area;
      await rex("session.float_block", { block_id: block, bounds: [x + w * 0.04, y + h * 0.04, w * 0.92, h * 0.6] });
    }
  }

  /** The starter's place in its tab, as fractions. */
  private async area(): Promise<number[]> {
    const { windows } = await rex("session.view");
    const find = (node: any): number[] | undefined =>
      node?.block_id === me ? node.rect : node?.split ? (find(node.split.before) ?? find(node.split.after)) : undefined;
    for (const layer of windows.flatMap((w: any) => w.layers)) {
      const rect = find(layer.layout);
      if (rect) return rect;
    }
    return [0, 0, 1, 1];
  }

  async hide() {
    const name = this.current;
    const block = name && this.blocks.get(name);
    if (block) await this.detach(name, block);
    rmSync(this.file(), { force: true });
  }

  private async detach(name: string, block: string) {
    const nested = this.file(name);
    if (existsSync(nested)) {
      await rex("session.detach_block", { block_id: readFileSync(nested, "utf8").split(" ")[1] }).catch(() => {});
      rmSync(nested);
    }
    await rex("session.detach_block", { block_id: block });
  }

  async closeAll() {
    rmSync(this.file(), { force: true });
    await Promise.allSettled([...this.blocks.values()].map((b) => run("rex", ["block", "close", "-s", me, b])));
    this.blocks.clear();
  }
}
