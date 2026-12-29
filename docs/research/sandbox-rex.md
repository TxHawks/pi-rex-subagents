# Can rex itself keep a sandboxed pi's subagents contained?

Follow-up to [the first report](sandboxed-subagents.md) for [#11](https://github.com/TxHawks/pi-rex-subagents/issues/11). The decision belongs to [#6](https://github.com/TxHawks/pi-rex-subagents/issues/6). Terms follow `GLOSSARY.md`.

Checked on 2026-12-29 with rex 1.1.0-preview.4 (API revision 69, the newest server in the [changelog](https://www.superlogical.com/rex/changelog)), Node 26.15.1 and macOS 27.2.1. The sandbox was `sandbox-exec`.

**How claims are marked**

- **[R1]**–**[R6]**: tested, listed [at the end](#experiments).
- Links and `rex api describe` go to docs or source, which I read but didn't run.
- *Inferred*: my conclusion, not tested.

"Outside", "marker" and "approach 3" (the starter starts it) mean the same as in the first report.

## Summary

1. **Rex still can't limit a client that reaches its socket.** The first report's conclusion holds, but one of its reasons was wrong: the socket's protocol is fully documented.
2. **A small filter in front of the socket works.** A sandboxed program started, peeked, hid and watched its own subagent through one, and every escape I tried failed.
3. **The filter is a better way to build approach 3**, because peek, hide, close, status and exit need no messages of their own. It only fits sandboxes that run on the Mac itself: a Unix socket can't cross into [podman's VM](sandbox-podman.md#shared-files).
4. **Block plugins can't enforce anything.** They can offer a pane type that always uses a launcher, but can't take the normal one away.
5. **Resume rules can fix the restart escape**, but only by changing the user's config. Removing `OSC7577_TOKEN` is simpler.
6. **Watching from outside fails.** A burst of panes gets past it.
7. **No rex plugin or pi package I found solves this.** One product, discobox, ships such a filter for its own use.

**For #6: v1 stays as recommended.** A role with a `launcher` can't start subagents. If that is needed later, build the filter instead of file requests, unless the launcher is a container.

## Can a sandboxed pi get a weaker connection?

Not one that helps. Rex does treat connection types differently, which the first report missed:

| Connection | What rex refuses | Can it start programs? |
|---|---|---|
| Unix socket | Nothing | Yes |
| TCP | 15 admin methods, such as `server.stop` and `server.config_reload` | **Yes** [R1] |
| Tailscale or a paired device | The same 15 (`rex api describe`) | Yes ([docs](https://www.superlogical.com/rex/docs/linux/remote-access#who-can-connect)) |
| A pairing "guest" | Everything except watching a pane's output (`rex api describe server.pairing.admit`) | No, so it can't start a subagent either |

- **Planned:** "authentication and authorization", so a server "can check who someone is" ([roadmap](https://www.superlogical.com/rex/docs/security/adopt-rex-at-work#our-roadmap)). It gives no date, and doesn't say that a client's actions could be limited.
- The changelog, and the three methods documented only for newer snapshot builds, add nothing about permissions.

## A filter in front of the socket

**The protocol is documented by the server itself.** `curl --unix-socket <socket> http://localhost/llms.txt` returns a full guide, and `/api/help` returns every method's schema. It is JSON messages over a WebSocket. A server also keeps accepting older API revisions, so a filter can stay on the one it was written for.

I wrote a minimal filter (8 KB of JavaScript, no dependencies). It ran outside, and the sandbox could reach only its socket. The normal `rex` CLI worked through it.

**What worked from inside the sandbox** [R2]
- Starting a hidden pane, peeking, hiding, reading its status and screen, and getting its exit code.
- The new pane ran in the same sandbox, because the filter puts the launcher in front of whatever command it is given.
- The new pane's own `rex` also went to the filter, so deeper levels stay inside too.

**What was refused:** 22 other calls, including typing into, reading or closing an outside pane, and opening a tunnel to the real socket [R2].

**What a real one must do**
- **Allow a short list of methods and refuse the rest.** Many others lead outside: `session.new_window`, `client.action`, `hosts.put`, and the `tunnel`, `fs` and `viewer` pane types.
- **Rebuild each request from known fields.** Drop `env`, `shell`, `host` and `initial_input`, and set the working directory itself.
- **Remember which panes it started**, and allow actions and events only for those.
- **Refuse a program name that starts with `-`**, or it could be read as an option of the launcher. `sandbox-exec` rejected my attempts, but others may not.
- **Limit the number of panes** (*inferred*). The user's whole server stops at 1,024 by default (`rex server run --help`).

| | |
|---|---|
| **Allow and block** | Allow the filter's socket by path. Block all others, as before |
| **Peeking** | Works, using the same calls as outside |
| **Cost** | Medium. The filter, its tests, and a process that lives as long as the sandboxed pi (about 70 MB as its own Node process). If it dies, pi loses rex but stays contained [R2] |
| **Could still escape** | Mistakes in the filter, and [the gaps no approach closes](sandboxed-subagents.md#gaps-no-approach-closes) |

Compared with file requests, it reuses the extension's normal rex code and doesn't need the starter to be running (*inferred*). But it sees a command, not a role, so it can't check `allowedAgents` or depth. That doesn't affect containment.

## Block plugins

A block plugin adds pane types to rex. It is a program or Lua module that `init.lua` declares with `rex.plugin`. They are new in 1.1, and the changelog calls them undocumented, and the Lua kind experimental. I wrote one by following community code, such as [rex-mail's](https://github.com/JonnyWalker81/rex-mail/blob/HEAD/internal/rexplugin/protocol.go) [R3].

- **It can always use a launcher.** Its pane ran in the sandbox, and came back in the sandbox after a server restart.
- **It can tell who asked.** Rex sends the caller's client ID, user ID and process ID with each new pane.
- **It can't replace the normal terminal.** Rex reserves names starting with `com.superlogical.`, so a sandboxed pi can simply ask for a normal pane. That wrote the marker.
- **Its panes aren't normal terminals.** Asking one for its program status failed, so our cards would need that rebuilt.

## Resume rules

These are settings in `init.lua` ([docs](https://www.superlogical.com/rex/docs/customize/resume-rules)). I tested them with a stand-in for pi under another name [R4].

| Rule | Effect |
|---|---|
| `rex.set("resume.trust.pi", false)` | Rex resumes no pi, including the user's own |
| `flags = {}` on the rule | A pi started with any flag isn't resumed, and a plain `pi` still is. Our launches normally have flags. A hostile program can get around it by restarting itself without flags |
| A rule for the launcher's own name | **The program came back inside its sandbox** |

The last one needs a launcher script that stays running and either reports itself to rex or has a rule with `detect = true`. A script that replaces itself with pi doesn't work.

`env -u OSC7577_TOKEN` is still the better fix: it needs no change to the user's config and affects only our launches.

## Watching from outside

A `rex do` script closed every new pane as soon as rex announced it [R5].

| How the panes were started | Programs that ran |
|---|---|
| One at a time, or 30 clients at once | 0 of 160 |
| 200 requests on one connection, three times | 0, 73 and 26 |
| One `session.new_window` with 32 panes, twice | 31 and 31 |

- **A program that detached itself kept running** after its pane closed.
- The announcement doesn't say who started the pane.
- Typing into an existing pane creates no pane, so there is nothing to announce (*inferred*).
- A Lua plugin can do the same without a script running, but let 15 of 16 through.

## Existing plugins and tools

I searched GitHub, npm, Hacker News, [awesome-rex](https://github.com/beejmaxx/awesome-rex) and the [plugin registry](https://github.com/bedirhangull/rex-plugin-registry).

| Project | What it does | Solves this? | Upkeep |
|---|---|---|---|
| [discobox](https://github.com/discobox-ai/discobox/blob/HEAD/pkg/rexrelay/methods.go) | Runs agents in containers, with an allow-list filter in front of each one's rex server | The idea, yes. It refuses every call that starts a pane | ★158, active daily, Apache-2.0 |
| [Glade](https://github.com/getglade/glade), [rexbox](https://github.com/acoyfellow/rexbox) | Run a whole rex server inside each container | No, this is the first report's approach 2 | ★7 and ★13, last changed 14 Dec and 19 Nov |
| 19 npm packages for using pi or agents with rex, such as `pi-rex-agents` | Mostly subagents or commands in rex panes | No. A keyword search of their source found none that adds a sandbox | Mostly active this month |
| [pi-sandbox](https://github.com/carderne/pi-sandbox) | Sandboxes pi's `bash`, not pi itself | A different design, see below | ★324, active |
| [Amber](https://github.com/rawnly/amber) | Plugin manager. Its README says plugins "are not sandboxed" | No | ★99, active |

- **discobox confirms the gap.** Its design lists "a server-side default command for blocks a client opens" as [something to ask rex's authors for](https://github.com/discobox-ai/discobox/blob/HEAD/docs/adr/26-12-08-817-rex-server-runs-every-terminal-and-exec-in-a-box-and-the-sandbox-agent-keeps-its-api-over-it.md).
- **Sandboxing only the tools avoids the problem.** With `pi-sandbox`, pi and its extensions stay outside, so our `subagent` tool could use rex normally while `bash` is confined (*inferred*, not tried with rex). It isn't a `launcher`, but may suit someone who wants both.

## Corrections to the first report

- **"A protocol I found no documentation for"** is wrong, as shown above.
- **"The config file can't react to events"** is true of `init.lua` itself, but a Lua plugin it declares can [R5].
- **A separate test server needs one more setting.** After a restart, rex reopens panes as the user's login shell. Mine ran a `rex` command, which started a stray server that kept its state in the real home folder, despite a temporary `HOME`. Put `REX_AUTOSTART=0` in the test server's environment. This matters for testing the extension.

## Not determined

- What Superlogical has said on Discord, which needs a sign-in. I also had no general web search.
- The filter with a real pi, the Rex app, nono or podman, or over a long time.
- Anything on Linux.

## Experiments

All ran on a separate rex server with stand-in programs and no model. The scripts and folders were removed.

- **R1:** called `session.new_block` and six admin methods over TCP.
- **R2:** ran the filter, used it from inside a sandbox with the `rex` CLI and a script, tried to escape, then stopped it.
- **R3:** wrote a plugin that starts programs through `sandbox-exec`, logged what rex sent it, restarted the server, and tried to register the built-in terminal's name.
- **R4:** read the resume records under each rule, then restarted with and without the launcher rule. Without it, the program came back outside and wrote the marker, as in the first report.
- **R5:** timed a watching script and a Lua plugin against a program that writes a file at once and then detaches. Without a watcher, all of them ran.
- **R6:** loaded a client script with `client.set_script`. It can't run commands or open files, but it can call rex, so a filter must refuse it.
