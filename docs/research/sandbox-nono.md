# nono as a `launcher` for a sandboxed pi

Follow-up to [the first report](sandboxed-subagents.md) for [#11](https://github.com/TxHawks/pi-rex-subagents/issues/11). The decision belongs to [#6](https://github.com/TxHawks/pi-rex-subagents/issues/6). Terms follow `GLOSSARY.md`. [nono](https://github.com/nolabs-ai/nono) is a command that runs another command in a sandbox. On macOS it uses the same system feature as `sandbox-exec`, and adds profiles, a supervisor process and a registry of ready-made packs.

Checked on 2026-12-29 with nono 0.84.0 (official macOS arm64 build, checksum verified), its `nolabs-ai/pi` pack 0.2.2, rex 1.1.0-preview.4, pi 1.12.0 and macOS 27.2.1.

**How claims are marked**

- **[N1]**–**[N9]**: tested, listed [at the end](#experiments).
- `nono:` is a path in the nono repository at tag `v0.84.0`. These, and links, were read, not run.
- *Inferred*: my conclusion, not tested.
- "Outside" means not in the sandbox. "Marker" means a file the sandbox can't write, so its appearance proves an escape.

## Summary

1. **nono works well as a launcher.** A real pi ran in a hidden pane with its screen, status, exit code, git worktree and message folder all working [N4].
2. **It does not contain pi by default.** The rex socket is reachable, also with nono's own pi pack, and a sandboxed command used it to escape [N1]. One profile setting closes this and keeps DNS [N2].
3. **`nono run` avoids the restart escape by itself. `nono wrap` doesn't,** but nono can drop the token in both [N5].
4. **A sandbox can't start another one inside itself** [N6].
5. **nono can let a sandboxed pi run one fixed command outside.** A real sandboxed pi started a sandboxed subagent in a hidden pane this way, without reaching rex itself [N7]. This could replace the request files of approach 3, but only for nono users.
6. **It is young.** Its security policy says guarantees are "not yet stable" and advises against production use (`nono:SECURITY.md`).

**The recommendation for #6 doesn't change:** in v1, a role with a `launcher` can't start subagents. [Details](#what-this-means-for-6).

## Running pi in it

**There is a ready pack:** `nono pull nolabs-ai/pi`, then `nono run --profile nolabs-ai/pi -- pi`. `pull` also adds an extension to pi's `settings.json` [N4]. The pack isn't enough here:

- It leaves the rex socket reachable. Its banner says `net proxy`, which suggests filtering, but nothing I tried was filtered [N1].
- **It can write all of `~/.pi`** [N4], including extensions, settings and pi's own program. An outside pi would later run whatever was put there (*inferred*).
- It doesn't work with `nono wrap`, which refuses it [N1].

**This profile worked** with both `run` and `wrap`, in a hidden pane and a git worktree [N4]. Start it with `nono wrap -s --allow-cwd --profile pi-rex --allow <message folder> -- pi …`.

```json
{
  "extends": "default", "meta": { "name": "pi-rex" },
  "workdir": { "access": "readwrite" },
  "groups": { "include": ["node_runtime", "git_config", "unlink_protection"] },
  "filesystem": { "allow": ["@git:common-dir", "$HOME/.pi/agent"], "read": ["<folder pi is installed in>"] },
  "environment": { "deny_vars": ["OSC7577_TOKEN"] },
  "unsafe_macos_seatbelt_rules": [
    "(deny network-outbound (remote unix-socket))",
    "(allow network-outbound (path \"/private/var/run/mDNSResponder\"))",
    "(deny file-write* (subpath \"<agent>\"))",
    "(allow file-write* (subpath \"<agent>/sessions\") (literal \"<agent>/auth.json\") (literal \"<agent>/models-store.json\") (regex #\"^<agent>/[a-z-]+[.]json[.]lock$\"))",
    "(deny file-write* (literal \"<common>/config\") (subpath \"<common>/hooks\") (literal \"<worktree>/.git\"))"
  ]
}
```

`<agent>` is the real path of `~/.pi/agent`, with symlinks resolved, and `<common>` is the repository's common git folder. The last rule names one repository, so it has to be written per project.

| | Result [N4] |
|---|---|
| **Screen, resizing, peek, hide** | Work. Status such as `working` and `done` reaches rex |
| **Exit codes** | Pass through. With `run`, a killed pi shows as 128 plus the signal number |
| **Closing the pane** | Ends pi, with both |
| **DNS and model access** | pi reached the model host. No real model was called |
| **Worktree with an outside git folder** | Fails by default (`not a git repository`). `@git:common-dir` fixes it. nono documents that token only for single commands, not whole profiles. A sandbox that pointed `.git` at another repository didn't get access to it |
| **Message folder** | Works both ways, and file watching sees outside writes |

**Three things to know**

- **Use `-s` and `--allow-cwd`.** Without them nono asks a question before pi starts, and after a failed run it asks which paths to allow. In a hidden pane nobody sees either [N9].
- **`nono run` can freeze the screen.** It sits between pi and rex, and stops passing on output if pi stops reading its input. I reproduced it with a test program: `run` froze, `wrap` didn't [N9]. Users report it with pi, often after scrolling ([#2340](https://github.com/nolabs-ai/nono/issues/2340)). The [fix](https://github.com/nolabs-ai/nono/pull/2375) isn't merged.
- **The temp folders are shared.** The default profile lets every sandbox read and write `/private/tmp` and `$TMPDIR`. A sandboxed pi read and overwrote another pi's message there [N9].

## The rex socket

The first report was right: **reachable by default, with `run`, `wrap` and the pi pack** [N1]. Any of these blocks it, and DNS kept working [N2]:

| Setting | Blocks | Note |
|---|---|---|
| `"filesystem": {"deny": ["<rex folder>"]}` | That folder's sockets | The cleanest option. Other servers, such as tmux, stay reachable (*inferred*) |
| The first two raw rules above | All sockets except DNS | What I'd use. The name starts with `unsafe_` because nono doesn't check what a rule means |
| `"network": {"allow_domain": [...]}` | All sockets, and all other hosts | The strictest. Needs `nono run` |

- `--block-net` also blocks it, but then pi can't reach its model.
- Symlinks, hard links and the `/System/Volumes/Data` form of the path didn't get around either of the first two [N3].
- **Don't check with `nono why`.** It answered `ALLOWED` for two profiles that did block the socket [N2]. Only a real connection attempt is reliable.

## The restart escape

The first report showed that a trusted record comes back outside, so I read the records and didn't restart a server.

| | What rex recorded [N5] |
|---|---|
| `nono wrap` | A real pi was **trusted**, to be resumed as plain `pi --session <id>` |
| `nono run` | Nothing, for a real pi. nono gives pi its own terminal |
| `nono run`, with a report faked in nono's name | Not trusted: `program_differs` |
| Either, with `deny_vars: ["OSC7577_TOKEN"]` | Nothing. The program never saw the token |

## Subagents

**Nesting fails in every combination:** nono in nono, `sandbox-exec` in nono, and nono in `sandbox-exec` [N6]. `pi -p` from a sandboxed pi's `bash` works and stays in the same sandbox [N6].

**One allowed command.** A profile can name commands that nono's supervisor starts outside the pi's sandbox, each in a small sandbox of its own ([docs](https://github.com/nolabs-ai/nono/blob/v0.84.0/docs/cli/features/tool-sandbox.mdx)). I allowed one script, `start-subagent ROLE TASK`, and gave only that script the rex socket [N7].

- A real sandboxed pi called it from `bash`. The subagent opened in a hidden pane in its own nono sandbox, couldn't write the marker, and left its result in the shared folder.
- The same sandbox still couldn't reach rex, or run the script by its full path.
- nono refuses to start if the pi could overwrite the script.
- **Variables the profile passes on carry the pi's own values.** The script saw a `HOME` that the sandbox had chosen. So pass none that matter, and set them in the profile instead. Unlisted ones and `PATH` changes didn't get through.
- The profile can add fixed arguments in front of the pi's own, such as who is asking. That gives the script a caller it can trust.
- A second sandbox couldn't borrow the script from the first [N8].
- The rule that blocks all sockets also blocks nono's own. It needs one more `allow`, for `/private/tmp/nono-tool-sandbox-*/supervisor.sock`.

**A call can also wait for an answer from a helper outside, over a Unix socket** ([protocol](https://github.com/nolabs-ai/nono/blob/v0.84.0/docs/protocols/approval-webhook-v1.md)). The helper gets the command, its arguments and a session ID. Allowing one role and refusing another worked, and with no helper running the call was refused [N7]. The starter's extension could be that helper. nono's own prompt is less useful, because it draws over pi's screen ([#1506](https://github.com/nolabs-ai/nono/issues/1506)). `nono attach` can show a running session in another pane [N9], but rex already does that for us. From inside a sandbox, the sockets it uses are blocked [N8].

**Could this replace approach 3? Partly.** It replaces the request files, and works even when the starter isn't running.

- **Still needed:** the script and its checks (role, depth, `allowedAgents`), one profile per launch to say who is asking, and a command each for peek, hide and close.
- **Risks and limits:** the script has full access to rex, so a mistake in it is an escape. It needs `nono run`, so the freeze above applies. Other launchers would still need approach 3.

## What could still escape

- **Credentials.** pi needs `auth.json`, and the network is open, so a sandboxed pi can read and send it. `allow_domain` limits where to. For API keys, nono can keep the real key outside ([docs](https://github.com/nolabs-ai/nono/blob/v0.84.0/docs/cli/features/credential-injection.mdx)). I didn't test that.
- **Project files that outside programs run,** such as `.pi/`. The profile above protects git's `config` and `hooks`, but not the project itself.
- **launchd was blocked,** and so was a shell command run through AppleScript [N8]. Controlling another app wasn't tested.

## Cost and maturity

- **Setup:** install nono, write a profile like the one above, and add the git rule per project. A mistake in it is silent, so the result needs testing.
- **Overhead:** a `run` launch took about 0.3 s and 20 MB more, `wrap` about 0.05 s and nothing after that [N9]. `run` also saves a log of every launch.
- **Pace and security:** 116 releases since February 2026, 6 in the last three months. 17 published advisories, 5 of them high. One matters here: until 0.79, denying a folder didn't block the sockets in it ([advisory](https://github.com/nolabs-ai/nono/security/advisories/GHSA-q7m6-rr8w-vjff)). Require 0.83 or later, which also fixed sandboxes using each other's supervisor.
- **Settings we'd rely on:** `deny_vars` dates from May 2026 and the raw rules from April (`nono:CHANGELOG.md`). The order of raw rules is an open bug ([#1566](https://github.com/nolabs-ai/nono/issues/1566)), and a change there could undo them. Breaking changes are still allowed before 1.0 (`nono:ROADMAP.md`).

## What this means for #6

1. **Keep the v1 rule:** no subagents for roles with a `launcher`, and always remove `OSC7577_TOKEN` in the extension, since not every launcher can.
2. **Check the socket from inside.** The extension runs in the sandboxed pi too, so it can try to connect at startup and warn if that succeeds. This works for any launcher.
3. **Keep message folders out of the temp folders.**
4. **If the README gives an example, use `nono wrap`** with the profile above. It avoids the freeze, and with the token removed it has no restart escape.
5. **If subagents are needed later,** approach 3 is still the one that fits every launcher. If only nono had to work, one allowed command would be less to build.

## Corrections to the first report

- **`~/.pi/agent` can't be fully read-only.** pi then failed to load its settings and models, because it creates `settings.json.lock` and `auth.json.lock` there [N4]. The profile above lists what it needs.
- **"The sandboxed pi can't peek, hide or close" isn't always true.** With nono, an allowed command could do it (*inferred* from [N7]).

## Not determined

- Real model calls, signing in, and keys held by nono.
- Whether the freeze happens with pi itself in rex. I used a test program that never reads its input.
- Anything on Linux, where nono works differently and doesn't restrict Unix sockets by default ([docs](https://github.com/nolabs-ai/nono/blob/v0.84.0/docs/cli/features/profiles-groups.mdx#af-unix-socket-grants)).

## Experiments

All used a separate rex server, a temporary home folder and pi's fake model. The one exception: N1 and N3 opened and closed a connection to the user's rex socket, without sending anything. The scripts were not kept.

- **N1:** connected to the socket under `run`, `wrap` and the pi pack, and started a pane through it under `run`, with and without the pack.
- **N2:** repeated that with four blocking settings, checked DNS and HTTPS, and compared with `nono why`.
- **N3:** tried symlinks, hard links and other forms of the path.
- **N4:** ran a real pi in hidden panes: status, resize, peek, exit, commits in a worktree, messages, and writes to its own settings.
- **N5:** read rex's resume records for real pis and for a stand-in, with and without the token.
- **N6:** nested sandboxes, and `pi -p` inside one.
- **N7:** one allowed command, from a shell and a real pi, then with an approval helper.
- **N8:** used another sandbox's command and terminal sockets, launchd and AppleScript.
- **N9:** prompts in hidden panes, the freeze, shared temp files, attach and detach, startup time and memory.
