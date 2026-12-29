# Messaging between pi processes: what pi and rex offer

Research for [#3](https://github.com/TxHawks/pi-rex-subagents/issues/3). Options only; the choice belongs to [#4](https://github.com/TxHawks/pi-rex-subagents/issues/4). Terms follow `GLOSSARY.md`.

Checked on 2026-12-29 with pi 1.12.0, pi-subagents 0.91.0, rex 1.1.0-preview.4, Node 26.15.1 and macOS 27.2.1.

**How claims are marked**

- **[E1]**–**[E6]**: seen in an experiment, listed [at the end](#experiments).
- `pi:` is a path inside `@earendil-works/pi-coding-agent@1.12.0`, `ps:` a path inside `pi-subagents@0.91.0`. A `dist` or `src` path means I read the code, `docs` means it is documented.
- *Inferred*: my conclusion, not tested.

## Summary

1. **Pi has no messaging between processes.** An extension can build one: it may open a Unix socket or read files, and inject what arrives with `pi.sendMessage()`. Both work while pi is idle or busy.
2. **`sendMessage()` accepting a message doesn't mean it was delivered.** While pi is busy, the message sits in memory. It is silently dropped if the user presses Esc, and can be lost if pi quits. Keep the saved copy until the message shows up in the receiver's pi session.
3. **rex reports a hidden pane's exit within milliseconds**, including after `kill -9`. The exit code can't separate "finished" from "was closed", and one launch setting makes rex report 0 for every exit.
4. **A pi can start hidden with one call**, `session.new_block`, with its command, environment, directory and size.
5. **pi-subagents uses files for most things and a Unix socket for pis in rex tabs.** Most of its fixes concern lost or repeated messages, not the transport itself.

Saving reports to disk first is already settled in the [map](https://github.com/TxHawks/pi-rex-subagents/issues/1). So the open question is how the receiver learns that a new file is there.

## 1. What a pi extension can do

### Sockets and files

- Both are ordinary Node code. Start them in `session_start`, not in the extension's factory function, and close them in `session_shutdown` (`pi:docs/extensions.md:252-256`). Pi ships a file-watching example, `pi:examples/extensions/file-trigger.ts`.
- **An uncaught error in a timer, watcher or socket callback ends pi** with exit code 1 (`pi:dist/modes/interactive/interactive-mode.js:3805-3834`) [E4].
- A Unix socket answered in 0.06 ms (median) [E5]. When a pi is killed with `kill -9`, the other end sees the connection close within 10 ms. The socket file stays behind and refuses connections [E4].
- A socket path can be at most 104 bytes on macOS. 105 fails with `EINVAL` [E5].
- `fs.watch` reported 20 of 20 new files, after 2–12 ms [E4]. See the [macOS hang](#what-it-had-to-fix) before relying on it.

### Injecting a message

| Call | Wakes the model? | Enters the pi session as |
|---|---|---|
| `sendMessage(m, { triggerTurn: true })` | Yes. If busy, it is delivered after the current tool calls | custom message |
| `sendMessage(m, { triggerTurn: true, deliverAs: "followUp" })` | Yes. If busy, it waits until the current work is finished | custom message |
| `sendMessage(m, { triggerTurn: false })` | No. The model sees it on its next request | custom message |
| `sendMessage(m, { deliverAs: "nextTurn" })` | No. It is held in memory until the next run starts | custom message |
| `sendUserMessage(text, { deliverAs })` | Always. Without `deliverAs` it is rejected while busy | user message |

Sources: `pi:docs/extensions.md:1627-1681`, all seen in [E3].

- None of these replaces an earlier message, so repeated `status` reports would pile up. To pass on only the latest, return it from `before_agent_start`, which can add a message to a starting run (`pi:docs/extensions.md:615-660`). It fires for runs started by the user and by `sendMessage` [E3], but not for a run already in progress.
- `ctx.hasPendingMessages()` ignores queued custom messages. It returned `false` with several waiting [E3]; it only counts user text (`pi:dist/core/agent-session.js:2150`, `:3021`).

### Telling user input from injected input

- The `input` event has a `source`: `interactive`, `rpc` or `extension` (`pi:docs/extensions.md:1127`). `sendMessage()` doesn't fire `input` at all. Instead, `before_agent_start` reports `messageType: "custom"` [E3].
- **Two things look like the user but aren't:** a task passed on pi's command line, and text typed into the pane through rex. Both arrive as `interactive` [E3].
- **The model can't tell the difference.** Pi sends custom messages to it with the `user` role, and leaves out `details` (`pi:docs/message-types.md:225-236`). The text itself must say who sent it.

### Knowing that a run has settled

- Use `agent_settled`. After `agent_end`, pi may still retry, compact or handle queued messages (`pi:docs/extensions.md:336`, `:663-693`). In [E3], a run with several messages queued behind it settled once, at the end.
- Its `aborted` field is true after Esc [E4].
- `agent_settled` means pi stopped, not that the job is done. An agent waiting for its subagents settles too (*inferred*).

## 2. What happens to a message in each state

| Receiver | Result |
|---|---|
| **Idle** | A waking message starts a run at once. A non-waking one is added to the pi session [E3] |
| **Busy** | Queued in memory, then delivered as in the table above [E3] |
| **Busy, then the user presses Esc** | **Queued waking messages are dropped, with no error or event.** A `triggerTurn: false` message survives [E4]. Esc clears both queues and puts only typed text back in the editor (`pi:dist/modes/interactive/interactive-mode.js:4165-4186`). `ctx.abort()` takes the same path (`:1647-1649`) |
| **Automatic compaction** | Queued, then delivered after compaction [E5] |
| **`/compact` while idle** | **A waking message starts a run in the middle of compaction**, using the old context. `agent_settled` then fires while `ctx.isIdle()` is false. Nothing was lost [E3] |
| **Reloading** | The old extension's socket is closed until the new one opens it, 7 ms in a minimal setup [E3], so senders must retry. Pi refuses to reload while busy or compacting (`pi:dist/core/agent-session.js:3193-3199`). Code that kept the old `pi` object gets an exception [E6] |
| **`/new`, `/resume`, `/fork`** | The extension restarts with a different pi session in the same process (`pi:docs/extensions.md:393`). An address based on the pi session ID changes; one based on a launch ID or `REX_BLOCK` doesn't (*inferred*) |
| **Quitting** | On SIGTERM while the model was replying, all three queued messages were lost. While a tool was running, the queued message was saved to the pi session but never answered [E3, E4] |
| **Closed** | The sender gets `ENOENT` after a clean exit, or `ECONNREFUSED` after `kill -9` [E3, E4] |

**Confirming delivery:** `message_end` fires with the message's `details` once a waking message enters the conversation. It doesn't fire for a `triggerTurn: false` message [E3], so check the pi session's entries for those.

## 3. How pi-subagents 0.91 does it

| What | How |
|---|---|
| Child asks its parent | A JSON file in a `requests` folder, with the answer in `replies`. The child checks every 250 ms and gives up after 10 minutes by default (`ps:src/intercom/native-supervisor-channel.js:15-25`, `:101-120`) |
| Parent steers or stops a child | JSON files in the run's `control` folder (`ps:src/runs/background/control-channel.js:1-15`) |
| Results | A result file, deleted once `sendMessage()` accepts the notice (`ps:src/runs/background/notify.js:1-5`). On macOS the parent checks every 3 s while work is running (`ps:src/runs/background/result-watcher.js:18`, `:755-766`) |
| Pi in a rex tab | A Unix socket in a private folder under `/tmp`, one JSON object per line. The child keeps its recent messages and resends them when the parent reconnects (`ps:src/extension/herdr-pi-bridge.js:92-134`, `:249-258`) |

Files are written to a temporary name and then renamed, so a reader never sees half a file (`ps:src/shared/atomic-json.js:19-61`).

For rex, it opens a background tab, not a hidden pane. It notices a dead pi by its socket closing, then asks rex about the pane (`ps:src/runs/shared/rex-pane-host.js:200-213`, `:229-235`). To run a request, it also types a command into the child's pane (`ps:src/runs/shared/herdr-placed-run.js:290-294`). [E3] shows that isn't necessary: a socket callback can call `pi.sendMessage()` directly.

### What it had to fix

Line numbers are in `ps:CHANGELOG.md`.

- **Lost notices.** Pi dropped a queued notice when it quit, and the result file was already gone. Notices are now recorded in the pi session and resent (605).
- **Repeated notices**, from several copies of the extension or from old watchers after a reload (1069, 2445, 3408).
- **`/reload` hung on macOS** while closing `fs.watch` watchers ([issue 1220](https://github.com/nicobailon/pi-subagents/issues/1220), 1942). It now polls on macOS (`ps:src/shared/watch-strategy.js`). I couldn't reproduce the hang in 25 reloads [E4], but that was one watcher in a minimal setup.
- **Missed file events**, fixed by also scanning the folder now and then (2097).
- **Waking the parent during `/compact`** (272). Pi's events don't say whether a compaction interrupted a run, so it patches pi's `compact` method (`ps:src/shared/compaction-interruption.js`).
- **Questions that expired** while the parent was busy (664), or that **reached the wrong pi session** after `/new` (135).
- **Notices mistaken for the user's words** by the model. They are now wrapped in a tag (561).
- **Pi exiting** because a background timer hit a file error (385, 386).
- **Slow starts.** A pi with many extensions needed more than 6 s, so it now gets 30 s (251).

## 4. What rex can add

### Events

- `rex events --json -s SESSION` streams everything in one rex session as JSON lines ([docs](https://www.superlogical.com/rex/docs/reference/events)). Hidden panes are included [E1].
- If pi dies, a leftover `rex events` process ends at the next event, and `rex wait` ends when its pane closes [E5].
- The docs mention no replay, so after reconnecting, compare against `session.list_blocks` (*inferred*).
- I found no documentation of the protocol the `rex` command uses to talk to the server, so an extension would run `rex` as a child process.

### Program status

- **Pi already reports its own state to rex**: `working`, `blocked`, `done`, `error` or `idle` (`pi:docs/terminal-setup.md:250-264`). It works in a hidden pane without any setup [E3]. `done` only means a run ended.
- It also reveals a pi stuck on a startup question. With an untrusted project, rex showed `blocked`, `permission`, "Trust project folder?" [E5].
- An extension could send its own status text, but it is limited to 2,048 bytes and each report replaces the previous one ([protocol](https://www.superlogical.com/rex/docs/build/program-status)). That suits a card, not a `done` report of up to 8,000 characters.

### Exits

All in hidden panes [E2, E3, E4]:

| What happened | `child_exited` | `block_closed` |
|---|---|---|
| Program exits with 7 | `exit_code: 7` | `exit` |
| `kill -9` | `exit_code: -1`, `signal: killed` | `exit` |
| Extension crashes pi | `exit_code: 1` | `exit` |
| SIGTERM or `ctx.shutdown()` | `exit_code: 0` | `exit` |
| Closed with `block.close` | not sent | `request` |
| Fails within 250 ms | with its exit code | not sent: the hidden pane stays open |

- `rex wait BLOCK --json` waits for one pane and returns its exit code. Once the pane is gone, it exits with 3, "not found" [E1].
- With `exit: { on_completion: false }`, the pane stays after its program exits. Its exit can still be read later, but someone must close it [E1].
- With `exit: { quick_exit_threshold_ms: 0 }`, quick failures close too [E5].
- `block.close` lets pi shut down cleanly: `session_shutdown` ran [E4].
- **An exit code of 0 doesn't mean the job is done.** Only a saved `done` report does.

### Typing into the pane

`com.superlogical.terminal.input` can paste text and press Enter. The text arrives as `interactive`, and it is added to whatever the user was typing: a half-written draft and the message were sent as one [E6].

## 5. Starting a pi hidden

`rex run` and `rex block new` always place the pane in a window, so use the API:

```sh
rex api call -s "$REX_BLOCK" session.new_block '{
  "flavor": "com.superlogical.terminal.shell",
  "label": "my-agent",
  "options": {
    "command": ["/absolute/path/to/pi", "--name", "my agent"],
    "cwd": "/path/to/worktree",
    "env": { "MY_LAUNCH_ID": "abc" },
    "size": { "columns": 120, "rows": 40 }
  }
}'
```

It returns the new `block_id`. The pane was `detached` from the start, and the directory, environment, size and an argument containing a space all arrived correctly [E1]. Pi's full interface ran this way [E3]. All options are listed by `rex block types --json`.

- **Environment:** the program gets the rex server's environment, not the starter's. Rex adds `REX_BLOCK` and `REX_SERVER`, but not `REX_SESSION` [E1, E2].
- **Don't pass secrets in `env`.** The CLI's own `--env` flag is documented as "saved with the terminal, not for secrets" ([docs](https://www.superlogical.com/rex/docs/reference/cli)). I assume the same for the API (*inferred*).
- **Size:** 80×24 if left out. A hidden pane can also be resized [E5].
- **Startup questions** block a hidden pi. `--approve` or `--no-approve` settles project trust (`pi --help`).

How the command is started matters:

| `options` | Exit code | `PATH` | Missing program |
|---|---|---|---|
| Default: through a login shell | Correct | From the login profile, not `~/.zshrc` | Exit 127, pane stays open |
| `shell: "none"`, `login: false` | Correct | Minimal system one | The call itself fails |
| `shell: "none"` alone | **Always 0 on macOS**, even after `kill -9` | not checked | Reported as exit 0 |

Source: [E1, E2]. In the last case macOS's `login` program sits between rex and the command. In my setup, `pi` wasn't on the `PATH` in either of the first two, so use an absolute path.

## 6. Options

### A. How a message travels

| | Gains | Costs |
|---|---|---|
| **1. Files, checked on a timer** | Fewest parts. Works when the receiver is busy, reloading or closed. Nothing to reconnect | Delay of up to one interval. Says nothing about whether the other pi is alive |
| **2. Files, plus `fs.watch`** | Near-instant | The reported macOS hang, and missed events, so a timer is still needed |
| **3. Files, plus a Unix socket that says "look now"** | Near-instant, and a closed connection shows the other pi is gone | Leftover socket files, the 104-byte limit, reconnecting after reloads. Files must still be checked at startup |
| **4. Socket only** | Fast | Loses messages when the receiver is closed. Conflicts with "saved before delivered" |
| **5. Through rex** (typed input, program status) | Nothing to build for simple states | Typed text looks like the user and mixes with their draft. Status is short and keeps only the latest |

Pi's RPC mode isn't an option for panes. It takes over stdin and stdout (`pi:docs/rpc.md:3`), so there would be no interface to show in a peek.

Options 1 and 3 can share the same files, so starting with 1 and adding the socket later wouldn't change the format (*inferred*).

### B. How a starter notices an exit

| | Gains | Costs |
|---|---|---|
| **1. One `rex events` process per starter** | Covers every pane, and includes pi's working or blocked state | Must filter out the user's other panes, and compare state after a restart |
| **2. One `rex wait` process per pane** | Simplest: it ends when the pi does, with the exit code | One extra process per agent or subagent |
| **3. The socket closing** | No extra process if A3 is chosen | Also closes on a reload, so it needs a second check |

All three miss exits that happen while the starter itself is closed. When it resumes, it has to check `session.list_blocks` once.

### Needed whichever is chosen

- Give each message an ID. Mark it delivered only once it is in the receiver's pi session, resend it otherwise, and ignore repeats.
- After an aborted run, check for messages that Esc dropped.
- Hold waking messages during compaction. `session_before_compact`, `session_compact` and `session_compact_failed` mark its start and end (`pi:docs/extensions.md:534-573`).
- Catch errors in every timer, watcher and socket callback.
- Say in the message text that it comes from another pi, not the user.

## 7. Not determined

- **Whether hidden panes return after the rex server restarts**, and whether pi resumes in them. The [docs](https://www.superlogical.com/rex/docs/features/session-restore) mention only sessions, tabs and panes. Testing it would have restarted the user's server. In [E3], rex marked the resume command of a pi started with flags as untrusted (`no_rule`). Pi's docs say such a pi comes back as a plain shell (`pi:docs/terminal-setup.md:288`). This matters for [#10](https://github.com/TxHawks/pi-rex-subagents/issues/10).
- Whether the macOS `fs.watch` hang still happens with many extensions loaded.
- Whether `rex events` can drop events under heavy load.
- Whether the exit code of 0 with `shell: "none"` is intended or a bug in this rex preview.
- Anything on Linux or Windows.

## Experiments

All ran in throwaway rex sessions, since closed. The pis used a temporary config and session folder, and pi-ai's built-in fake model, so no model tokens were spent. A small test extension logged pi's events and accepted commands over a Unix socket. The scripts were not kept in the repo.

- **E1:** started hidden panes with different options, and recorded `rex events`, `rex wait` and `process` output.
- **E2:** compared shell and login settings for exit codes, `kill -9`, missing programs and quick failures.
- **E3:** one hidden pi, sent every kind of message while idle, busy, compacting and reloading, then SIGTERM with a message queued.
- **E4:** Esc with messages queued, `ctx.shutdown()` while busy, SIGTERM during a model reply, `kill -9` with a socket connected, an extension crash, `block.close`, and 20 watched files followed by 25 reloads.
- **E5:** socket speed and path limit, automatic compaction, the project trust question, leftover `rex` processes, `quick_exit_threshold_ms: 0`, and resizing a hidden pane.
- **E6:** typing into a pane that already held a draft, and using the old `pi` object after a reload.
