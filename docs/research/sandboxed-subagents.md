# Can subagents of a sandboxed pi be kept in the sandbox?

Research for [#11](https://github.com/TxHawks/pi-rex-subagents/issues/11). The decision belongs to [#6](https://github.com/TxHawks/pi-rex-subagents/issues/6). Terms follow `GLOSSARY.md`.

Checked on 2026-12-29 with rex 1.1.0-preview.4 (API revision 69), pi 1.12.0, pi-subagents 0.91.0, Node 26.15.1 and macOS 27.2.1. The sandbox in every test was macOS's own `sandbox-exec`.

**Follow-ups:** [nono](sandbox-nono.md), [podman](sandbox-podman.md) and [the rex side](sandbox-rex.md) were each tested afterwards. This report was corrected on 2026-12-30 where they proved it wrong, marked "corrected".

**How claims are marked**

- **[E1]**–**[E6]**: tested, listed [at the end](#experiments).
- `pi:` is a path inside `@earendil-works/pi-coding-agent@1.12.0`, `ps:` a path inside `pi-subagents@0.91.0`. Links go to docs or source. All of these were read, not run.
- *Inferred*: my conclusion, not tested.

"Outside" means not in the sandbox. "Marker" means a file in a folder the sandbox can't write to, so its appearance proves an escape.

## Summary

1. **Both escapes are real.** A sandboxed pi that can reach the rex socket can start any program outside, or type into any pane.
2. **Blocking the socket stops both, and pi still works.** Its status, exit and peek still work, because they go through the terminal or are done from outside.
3. **There is a third escape, and it needs no attack.** When the rex server restarts, rex can bring a sandboxed pi back *without* its sandbox. Removing one environment variable at launch prevents it.
4. **Rex can't enforce anything per client.** Any connection has full access.
5. **A sandboxed rex host works, but isn't enough alone.** The sandboxed pi still has to ask someone outside to show the pane, and that is already the third approach.
6. **Asking the starter works and is the simplest full solution.** The cost is that every rex action of the sandboxed pi has to be passed on, not only starting.

So containment is achievable, but only partly by us: the launcher must block the rex socket, and we can't make it do that.

**Recommendation for #6:** in v1, a role with a `launcher` can't start subagents, and an unknown launcher name stops the launch. See [the end](#recommendation).

## Are the escapes real?

Yes. The sandbox allowed everything except writes outside one folder.

| From inside the sandbox | rex socket reachable | rex socket blocked |
|---|---|---|
| Write the marker directly | Blocked | Blocked |
| `session.new_block` with a command that writes it | **Marker written** | Connection refused |
| Type that command into an outside pane with `rex send` | **Marker written** | Connection refused |

- Both were tested on a separate throwaway server, and once on the user's server inside a throwaway rex session [E2].
- A real sandboxed pi, using its `bash` tool, escaped the same way [E2].
- The reason is that a sandbox covers a process and what that process starts. The rex server starts the pane, and it is outside.
- `pi-subagents` doesn't have this problem, because it starts the launcher as its own process (`ps:src/runs/background/async-execution.js:591-592`), so nested ones stay inside.

### Blocking the socket

- **Denying file writes is not enough.** macOS treats connecting to a Unix socket as network access ([nono's docs](https://github.com/nolabs-ai/nono/blob/main/docs/cli/internals/seatbelt.mdx#unix-socket-connections)) [E2].
- **Block all Unix sockets, then allow the DNS one,** `/private/var/run/mDNSResponder`. With every socket blocked, host names no longer resolve, so pi couldn't reach its model [E6].
- Blocking only rex's path also worked. A symlink didn't get around it, and making a hard link was refused [E2]. But other servers, such as tmux, have sockets that start programs too (*inferred*).
- **Real tools differ.** Anthropic's `srt` blocks Unix sockets by default ([README](https://github.com/anthropic-experimental/sandbox-runtime#readme)). nono allows network access by default, which on macOS includes sockets, unless a rule denies the path (nono's docs, above).

With the socket blocked, a hidden sandboxed pi still ran its tools, reported `done` to rex, and could be peeked and hidden from outside [E2, E5]. What it loses is every `rex` command, including a peek at its own subagents.

### The third escape: rex restarts it without the sandbox

- Pi tells rex how to resume it, using an escape sequence and a token from its environment, `OSC7577_TOKEN` (`pi:docs/terminal-setup.md:266-268`). This doesn't use the socket.
- Rex refuses to resume a program that runs under a sandbox ([docs](https://www.superlogical.com/rex/docs/customize/resume-rules)). **But `sandbox-exec` replaces itself with the program, so rex can't see it was there.** Rex marked a real sandboxed pi as trusted, to be resumed as plain `pi --session <id>` [E3].
- I restarted a throwaway server with a stand-in program named `pi`. **It came back outside the sandbox and wrote the marker**, both from a hidden pane and a visible one [E3].
- `nono wrap` also replaces itself, while `nono run` stays as a parent process ([docs](https://github.com/nolabs-ai/nono/blob/main/docs/cli/features/execution-modes.mdx)). With a wrapper that stays, rex answered `wrapped` and didn't resume it [E3].
- Pi's report includes flags such as `--tools` and `--approve`, and rex's built-in rule accepts none. So most of our launches would come back as a plain shell instead (*inferred* from both docs). That is luck, not protection: a program holding the token can report the short command itself.
- **Fix:** start with `env -u OSC7577_TOKEN <launcher> pi …`. Rex then had nothing to resume [E3, E5]. Setting the variable to `null` in `session.new_block` did not remove it [E3].

Rex's protocol page describes this risk and says whoever starts the sandboxed program should remove the token ([docs](https://www.superlogical.com/rex/docs/build/program-resume#security)).

## Approach 1: rex enforces it

**Not possible in this version.**

- "A connection to a server can do anything that server can" ([docs](https://www.superlogical.com/rex/docs/linux/remote-access#who-can-connect)). The same page says a full authorization system is planned.
- `server.whoami` shows who is connected, and its notes say not to use it to decide what a client may do (`rex api describe server.whoami`). A sandboxed pi has the same user ID as the user's app [E2].
- The [device policy](https://www.superlogical.com/rex/docs/server/device-policy) only turns off remote features, for everyone.
- I found no option that forces panes through a given command (`rex server run --help`), and `init.lua` can't react to events itself ([Lua events](https://www.superlogical.com/rex/docs/automate/lua-events#invalid-in-configuration-files)). Corrected: a Lua plugin it declares can, but [too late to stop a burst of panes](sandbox-rex.md#watching-from-outside).
- The login server separates people by system account, but only on Linux and FreeBSD ([docs](https://www.superlogical.com/rex/docs/linux/login-server)).

| | |
|---|---|
| **Allow and block** | Nothing to configure. The socket is all or nothing |
| **Peeking** | Not affected |
| **Cost** | Can't be built into rex. Corrected: the socket's protocol is documented, and [a filter in front of it works](sandbox-rex.md#a-filter-in-front-of-the-socket) |
| **Could still escape** | Everything |

## Approach 2: a rex server inside the sandbox

**It works and contains well, but adds a server without removing the need to ask.**

I ran a second rex server inside `sandbox-exec` and declared it as a host of a throwaway outside server [E4].

**What worked**
- A pane started with `host` set appeared in the outside rex session, ran inside the sandbox, and couldn't write the marker.
- Peeking worked: `session.move_block` placed it beside another pane, `session.detach_block` hid it, and it kept running. Typing, reading the screen, program status and exit codes also came through.
- A real pi ran there and was contained.
- From inside, the outside server couldn't be reached, not even by adding it as a host.
- After the inner server was killed and started again, it resumed its programs inside the sandbox, because the server itself is sandboxed.

**What didn't**
- **A pane that the sandboxed pi starts on the inner server is not visible outside**, even when added to the inner copy of the rex session. Only a call to the outside server creates a visible one, and the sandbox can't make it. So approach 3's request is still needed.
- `sandbox-exec` can't run inside `sandbox-exec` [E6]. Everything on one inner server shares one sandbox, so each different sandbox needs its own server.
- Plain shells failed, because macOS sandboxes can't run `/usr/bin/login`. Commands worked, except with `shell: "none"`, which also needs `login: false`.
- The first calls failed with "the host has not been reached", then worked seconds later, so launches need retries.
- When the inner server died, its panes stayed listed as unavailable.
- Panes on it had no `REX_SERVER`, so plain `rex` looked for the default server. That is the user's, so its socket must be blocked here too.

| | |
|---|---|
| **Allow and block** | Allow the inner server's own socket and state folder, and creating terminals. Block all other sockets |
| **Peeking** | Works |
| **Cost** | High: start, watch and stop one server per sandbox (about 55 MB for a nearly idle one), add each to the user's host list, retry, clean up, and build approach 3's request as well |
| **Could still escape** | Nothing through rex in my tests. The outside server does connect to a server that sandboxed code controls, so a bug in rex could be used (*inferred*) |

Hosts would have to be added to the user's own server, through `init.lua` or `hosts.put`. They would then show up in the user's list of hosts (*inferred*).

## Approach 3: the starter starts it

**It works, with the fewest new parts.** The sandboxed pi writes a request to a file. Its starter, outside, starts the subagent through the same launcher.

I tested this with two real pis and a small script in place of the starter's extension [E5]. The sandboxed pi wrote a request with `launcher: "none"` in it. The script ignored that field and used its own launcher. The subagent ran in a hidden pane, couldn't write the marker or reach rex, and left its result where the sandboxed pi could read it. Peeking from outside worked.

**More than starting has to be passed on.** The sandboxed pi can't peek, hide, close or notice an exit either, since all of those use rex. Its cards would look normal, but every click becomes a request.

**The starter must be running.** An agent keeps working after the assistant quits, so its requests would wait until the assistant's pi session is resumed.

**What the starter must check** (*inferred*):
- **Take only a role name and a task.** Never a command, launcher, environment or path.
- **Always use the requester's launcher.** Role files in the project may be writable from inside the sandbox, so a role that names no launcher, or another one, must not win.
- **Always use the requester's working directory.** Some launchers can open it to the sandbox, such as nono's [`workdir` setting](https://github.com/nolabs-ai/nono/blob/main/docs/cli/features/profiles-groups.mdx), so asking for the home folder could widen the sandbox.
- **Count depth and check `allowedAgents` outside**, since the sandboxed pi could lie about them.

| | |
|---|---|
| **Allow and block** | Allow the pi's own message folder, its model and DNS. Block all other sockets, and writes to launch settings, role files and `~/.pi/agent` |
| **Peeking** | Works, but the starter has to do it |
| **Cost** | Medium: request and reply messages for start, close, peek, hide and exit, plus the checks above. It can reuse the files that carry reports |
| **Could still escape** | Mistakes in those checks, and the general gaps below |

## Gaps no approach closes

These belong to the launcher, or to anything a sandboxed pi shares with the outside.

- **Shared files.** A project's `.pi/` or `.git/config` can make an outside pi or git run code (`ps:docs/agents.md:395`). `~/.pi/agent` should be read-only for the same reason (`:393`). Corrected: not all of it can be, because pi writes its pi sessions, `auth.json` and lock files there ([list](sandbox-nono.md#running-pi-in-it)). A worktree's `.git` and `commondir` files are a way out too ([podman](sandbox-podman.md#what-could-still-escape)).
- **Saved launch settings.** The extension will save these to reopen agents. If a sandboxed pi can edit them, it can remove its own launcher and wait to be reopened. `pi-subagents` had this problem and fixed it (`ps:CHANGELOG.md:373`).
- **Reports.** A report is text from a sandboxed model that an outside model with `bash` acts on (*inferred*).
- **Other ways to start programs**, such as Apple Events and launchd. `srt` blocks them ([source](https://github.com/anthropic-experimental/sandbox-runtime/blob/main/src/sandbox/macos-sandbox-utils.ts)); a homemade `sandbox-exec` profile may not (*inferred*).

## Comparison

| | Contained? | Peeking | Cost | Main remaining risk |
|---|---|---|---|---|
| **No subagents for `launcher` roles**, socket blocked | Yes [E2] | Of the pi itself: yes | Very low | A launcher that doesn't block the socket |
| **1. Rex enforces it** | No | – | Not possible | Everything |
| **2. Sandboxed host** | Yes [E4] | Yes | High | More parts to fail, plus approach 3's request |
| **3. Starter starts it** | Yes [E5] | Yes, through the starter | Medium | Mistakes when checking requests |

All of them need the launcher to block the socket, and the token to be removed.

## Recommendation

For [#6](https://github.com/TxHawks/pi-rex-subagents/issues/6) to decide:

1. **A role with a `launcher` can't start subagents in v1.** Leave the four tools out even if the role lists `subagent`, and tell the user. Such a pi then needs nothing from rex, only its message folder. If it needs help, it can still run `pi -p` with `bash`, which stayed in the sandbox [E6].
2. **An unknown launcher name stops the launch.** Continuing would run the role without its sandbox. `pi-subagents` does the same (`ps:docs/agents.md:368`).
3. **Always remove `OSC7577_TOKEN`** when a role has a `launcher`.
4. **Say in the README that a launcher used as a sandbox must block the rex socket,** and the Mac's `localhost` if rex listens there. The extension could also check this at startup by trying to connect, and warn if it succeeds.
5. **If this is needed later, the launcher decides how to build approach 3.** With one that runs on the Mac itself, such as nono, use a [filter in front of the socket](sandbox-rex.md#a-filter-in-front-of-the-socket). With containers, use request files, because Unix sockets don't cross into podman's VM ([podman](sandbox-podman.md#shared-files)). Nothing above gets in the way of either.

## Not determined

- How the user's Rex app shows or controls a sandboxed host, and whether a host's panes survive a restart of the outside server.
- How `srt` and Docker behave here in practice. nono and podman have their own reports.
- Whether pi's own `bash` tool could recover the token. Pi removes it from its environment at startup (`pi:docs/terminal-setup.md:290`).
- Anything on Linux.

## Also found, for other tickets

- **[#10](https://github.com/TxHawks/pi-rex-subagents/issues/10): hidden panes do come back after a rex server restart, still hidden** [E3]. This was open in the [messaging research](https://github.com/TxHawks/pi-rex-subagents/blob/research/pi-process-messaging/docs/research/pi-process-messaging.md). A trusted program is resumed. Anything else becomes an idle hidden shell that someone has to close.
- If rex resumes a pi and the extension also reopens it, two pis would write to one pi session (*inferred*). Removing the token from every launch would avoid that.
- **Testing the extension:** a second rex server can be fully separate, using `--listen`, `--state-dir`, `--config` and `REX_RUNTIME_DIR` [E1]. Corrected: also set `REX_AUTOSTART=0` and a temporary `HOME`, or a restart can start [a stray server](sandbox-rex.md#corrections-to-the-first-report).

## Experiments

All used temporary folders, since removed. The pis used a temporary home folder and pi-ai's fake model, so no model tokens were spent. The scripts were not kept.

- **E1:** ran a separate rex server while a sandbox blocked its writes to the home folder and its access to the user's socket. It started and created panes, kept all its files in its own folders, and the system log showed no blocked attempt to write elsewhere.
- **E2:** tried both escapes from a script and from a real pi, with the socket open, all sockets blocked, and only rex's path blocked, including through links.
- **E3:** read the resume records of real sandboxed pis. Then restarted the throwaway server with a stand-in `pi`: hidden, visible, without the token, and under a wrapper that stays. Also restarted with a hidden `sleep`, and tried removing the token through `env`.
- **E4:** ran a sandboxed rex server as a host: start, peek, hide, type, status, exit codes, a real pi, attempts to get out, then killed and restarted it.
- **E5:** a sandboxed pi asked an outside script for a subagent, which was then peeked and hidden.
- **E6:** ran `sandbox-exec` inside itself, looked up host names with sockets blocked, and ran `pi -p` from a sandboxed pi's `bash`.
