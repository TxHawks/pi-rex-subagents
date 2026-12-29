# Prototype: only the agent's tools in the container

Throwaway, for [#12](https://github.com/TxHawks/pi-rex-subagents/issues/12). Tried on 2026-12-30 with pi 1.12.0, rex 1.1.0-preview.4, podman 6.2.1 and pi's fake model.

**Tested**: seen in a real pi in a hidden pane. **Read**: from source or docs. **Inferred**: my conclusion.

## The answer

**It works, and nothing I tried through the tools reached the Mac.** All pis run on the Mac, in normal hidden panes. The container needs only bash, git, ripgrep and fd: no pi, no rex, no login.

**The weak point: the wall is our extension, not the place pi runs in.** A pi that starts or continues without the extension uses its own tools, on the Mac, without asking. I found three ways to get there. Each has a small fix (point 3).

**One real leak, with a fix that worked.** With `pi-claude-bridge`, Claude Code replaces `@path` in a prompt with that file, on the Mac. So an agent could get a Mac file by writing `@/Users/…` in a subagent's task. Changing the `@` before Claude Code sees it stopped this (point 9).

## The nine points

**1. Containment: holds (tested).**

- Tried: absolute Mac paths, `..`, symlinks in the clone, `~`, `file://` and `!` commands. No marker appeared on the Mac, and no Mac file was read.
- Writing to a Mac path "succeeds", but inside the container. That is safe but can confuse the model.
- None of pi's environment gets in, only four harmless `PI_*` values. Pi's own `gondolin` example passes everything.
- Pi draws a preview of an `edit` by reading the file on the Mac. The model doesn't get it, but the pane shows it. The prototype turns this off.

**2. Tools that stay on the Mac: refused (tested).**

- Pi's tools: `read`, `bash`, `edit`, `write` (on), `grep`, `find`, `ls`, `powershell`, `codemode`, `tool_search` (off), and with MCP `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource` and each server's own (read).
- The prototype moves the first seven that aren't `powershell`, and `!`. `grep` had to be rewritten, because pi's always runs on the Mac.
- Tools from extensions and MCP servers run on the Mac. A list of allowed tools refuses them, also when they are registered later or called from `codemode`. `codemode` itself can stay.
- The list covers tools only. Extensions can also react to events, for example by formatting a file after each edit, and that still happens on the Mac (read). MCP servers still start there.
- **If another extension also replaces one of the seven tools, pi refuses to start.**

**3. Failing safely: yes, while the extension is loaded (tested).**

- All seven tools and `!` fail with a clear message when the container is stopped or removed, or podman can't be reached. A container killed during a command ends it with exit code 137.
- `/reload`, `/new`, `/fork` and `/resume` keep the container. Its name is saved in the pi session.
- Rex's resume record has `-e extension.ts` but not our own flags. Run by hand, that command found its container again. Rex doesn't trust it (`no_rule`), so it wouldn't run it by itself.

| Tools ran on the Mac when                                                                                                            | Fix                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The extension broke, then `/reload`. `--no-builtin-tools` didn't help                                                                | A second small extension that blocks everything if the first is missing (`guard.ts`, tested). Load both from a copy that updates don't touch (inferred) |
| The extension was only in `settings.json`, and another pi had that file locked at the start. This happens when several start at once | Start with `-e` and `--container`. Without the extension, pi then refuses the unknown flag (tested)                                                     |
| Someone opened the pi session without the extension                                                                                  | Keep these pi sessions in a folder of their own, so `/resume` doesn't list them (inferred)                                                              |

**4. Project files: usable as text (tested).**

- Run the Mac's pi in an empty folder per agent. It must keep existing, or pi asks what to do when the pi session is opened again (read).
- `AGENTS.md` and skills in the clone reach the prompt as text, with their paths in the container. Prompt templates could go the same way (inferred).
- **Never load the clone's `.pi/` on the Mac.** With `--approve` in a Mac copy of the clone, its extension and its MCP server both ran on the Mac.
- In a peek: `@file` completes nothing. An extension can add its own completion (read). Pasted images work once copied in. The footer has no branch, so the prototype shows it as a status.

**5. Files from the Mac: copy them in, at the same path (tested).**

- `read` then needs no exception. A skill's scripts work too, and changes don't come back to the Mac.
- Pi also saves long `bash` output on the Mac and gives the model that path. The prototype copies that file in as well.
- Only the extension may choose these files, never the model or a role from the clone.

**6. Subagents: always in the agent's container (tested).**

- True for roles with `tools`, `excludeTools` or `extensions`, and two levels deep. Hidden panes, status, peek and exit notices work as in the map.
- **Subagents that edit one file at the same time can lose each other's changes.** Two of four edits disappeared. Pi's lock only covers one pi, and reading and writing are now about 80 ms apart. The prototype refuses to write if the file has changed.
- Several pis starting at once can miss `settings.json`, and then have no default model. One hung that way. Always pass `--model`.

**7. Stopping: works (tested).**

- Esc, a timeout, `kill -9` of pi, and closing the pane, even with a hung pi, all stopped the process inside within 0.2 seconds.
- The fix is about ten lines of shell: the command lives as long as its input stays open.
- A process that starts its own process session survives, as on the Mac.

**8. Behaviour and speed: close to normal (tested).**

- 36 of 43 calls gave exactly the same result: odd file names, binary files, images, long output, exit codes and line endings. The other seven differ only in wording or spacing. Output streams.

| Median of 30 | Normal | In the container |
| ------------ | ------ | ---------------- |
| `bash`       | 8 ms   | 64 ms            |
| `read`       | 0 ms   | 84 ms            |
| `edit`       | 1 ms   | 124 ms           |

- These used podman's local socket. Its default SSH connection takes about 126 ms per `podman exec`, about twice as long.
- 300 calls add half a minute to a minute in total (inferred). That is little next to the model's own time. One connection that stays open took 0.7 ms, if it ever matters.

**9. Your model provider: tool calls go through pi (read).**

- `pi-claude-bridge` 0.13.4 starts Claude Code with no tools of its own, and passes every call to pi. So the moved tools apply.
- Claude Code itself still runs on the Mac, in pi's folder. It skips `CLAUDE.md`, project settings and other MCP servers, but runs the hooks in `~/.claude/settings.json`.
- It tells Claude the Mac's folder and system, which are wrong for an agent in a container. The user's hooks may add more of that.
- **`@path` in a prompt sent the Mac file's content to the model (tested).** Absolute, relative, quoted and `~` paths all did, also in text an extension injects, such as a report. Output of a command didn't.
- `at-path.ts` puts an invisible character after each `@`, and then none of them did (tested). It has to run in every pi, including the assistant, which receives reports.
- A start text that begins with `@` is different: pi's own command line loads that file. So send tasks as messages (tested).
- This was tested with the real bridge and Claude Code against a fake API on the Mac, so no tokens were spent.

## Compared with all of pi in the container

|                         | Only the tools                                         | All of pi                                                                                                                        |
| ----------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| To build                | The seven tools, the list, the guard, copying files in | An image with pi and Linux builds of every extension, a login inside, a way to ask the Mac for subagents, messages across the VM |
| If something goes wrong | Tools may run on the Mac                               | It stays inside                                                                                                                  |
| Model login             | Stays on the Mac                                       | Every command inside can read it                                                                                                 |
| Other extensions' tools | Refused                                                | Work, once installed inside                                                                                                      |
| Memory in the VM        | Under 1 MB while no command runs                       | About 90 MB for each pi                                                                                                          |

**Recommendation: only the tools.** It keeps rex, peeks, reports and logins as they are, and its known gaps have small fixes. Choose all of pi if extensions' own tools must work for agents, or if you don't want to rely on our extension as the wall.

For the other questions in #12, I'd refuse tools that can't be moved, and not start an agent whose container can't start.

## Not determined

- Anything with a real model.
- A podman that hangs instead of failing, a sleeping Mac, a restarted VM, large repositories, and Docker.
- How `git push` and `gh` get a login. `git fetch` from the Mac through `podman exec` works (tested).

## Running it

`node check.mjs` takes about two minutes. It needs podman, rex and pi 1.12.0 in `~/.pi/agent/install`. It uses its own rex server, temporary folders and containers named `toolsproto-…`, and removes them at the end. Add a group name to run only that one: `contain`, `tools`, `safe`, `files`, `subagents`, `stop` or `behave`.
