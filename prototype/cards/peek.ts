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

export class Peeks {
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
    const gone = [...this.blocks].filter(([, block]) => !alive.has(block)).map(([name]) => name);
    for (const name of gone) {
      if (this.current === name) rmSync(this.file(), { force: true });
      this.blocks.delete(name);
    }
    return gone;
  }

  async toggle(name: string, columns: number, takeFocus: boolean) {
    const before = this.current;
    if (before === name) return this.hide();
    const block = await this.start(name);
    // Replacing a peek: split the old one, then hide it, so the starter's own size never changes.
    const old = before ? this.blocks.get(before) : undefined;
    const direction = columns >= 140 || (old && columns >= 70) ? "horizontal" : "vertical";
    await rex("session.move_block", { block_id: block, anchor_block_id: old ?? me, direction, side: "after" });
    if (old) await this.detach(before!, old);
    writeFileSync(this.file(), `${name} ${block}`);
    if (takeFocus) await rex("session.focus_block", { block_id: block });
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
