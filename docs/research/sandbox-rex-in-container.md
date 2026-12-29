# Running the whole rex session in a container

Follow-up to [the first report](sandboxed-subagents.md) for [#11](https://github.com/TxHawks/pi-rex-subagents/issues/11). The decision belongs to [#6](https://github.com/TxHawks/pi-rex-subagents/issues/6). Terms follow `GLOSSARY.md`.

Checked on 2026-12-30 with rex 1.1.0-preview.4 on the Mac and in the container, pi 1.12.0, podman 6.2.1 and macOS 27.2.1.

**Since this was written:** [each agent gets its own container](https://github.com/TxHawks/pi-rex-subagents/blob/main/docs/adr/0001-each-agent-gets-its-own-container.md), so shape A isn't the plan. A [filter prototype](../../prototype/rex-app-filter.mjs) blocks the requests to the app described below, so the app's Remote Control setting could stay on. It was tested with a stand-in, not the real app.

**How claims are marked**
- **[C1]**–**[C8]**: tested, listed [at the end](#experiments). [P…] points to tests in the [podman report](sandbox-podman.md).
- Links and `--help` were read, not run. *Inferred*: my conclusion, not tested.
- "Inside" means in the container, "outside" on the Mac. "Marker" means a file on the Mac that only something outside should be able to create.

**The two shapes.** **A:** the assistant and everything it starts run in one container's rex session, and the user connects to that. **B:** the assistant stays on the Mac, and one agent runs in a container with its own rex server.

## Summary

1. **Shape A works, and our design needs no changes.** Hidden panes, peeks, status, typing and exit notices all worked, two levels deep. Nothing started inside ran outside [C1].
2. **The weak point is the user's Rex app.** Code inside can ask any connected app to perform actions, including changing its settings. The app's "Remote Control" setting decides whether it obeys. I didn't connect the real app, so how it reacts is [not determined](#not-determined).
3. **No open port is needed.** SSH carried by `podman exec` worked with the official `rex` command [C4].
4. **The checkout problems go away,** because nothing is shared. Work comes out with `git fetch` [C8].
5. **Shape B works for starting subagents, without request files.** But the user can't peek at them from outside with rex's own tools.

**For #6: v1 stays as recommended.** A role with a `launcher` can't start subagents. The README can add that to sandbox *everything*, the user can run the whole rex session in a container, once the app has been checked by hand.

## Does it contain everything?

| Attempt from inside | Result |
|---|---|
| Pi starts a hidden pane, whose pi starts another, which writes the marker | All ran inside. No marker on the Mac [C1] |
| Use the user's rex socket by its path | It doesn't exist inside [C6] |
| Reach the Mac's `localhost` | Blocked by the podman report's `blackhole` network. Open without it [C7, P4] |
| **Ask a connected client to act, with `client.perform`** | **Delivered** [C3] |

**The last one matters.** I connected a stand-in for the Rex app, which only wrote down what it was asked:
- It received a request to change one of the app's settings, sent from a sandboxed pi's `bash`.
- It received `client.url.open` too, sent by a plain `rex open <url>`. For a file, `rex open` [downloads it to the Mac and opens it](https://www.superlogical.com/rex/docs/reference/cli) in its default app.
- The request names who sent it only as "uid 1001", the same as the app's own connection. So the app can't tell the user's commands from the sandbox's.
- The `rex` command connected as a client didn't act on such a request. It timed out.

**What limits it** (read)
- [Remote Control](https://www.superlogical.com/rex/docs/reference/mac-settings#setting-client-info-remote-control): "Let Rex and other clients perform actions in this app". The docs show one switch for all servers, not one per host. Turning it off also stops `rex do` from controlling the app on the Mac.
- Shortcuts and `init.lua` come from the user's "home" server, which is the Mac unless changed (`rex home --help`). So an `init.lua` inside shouldn't be able to bind keys in the app (*inferred*).
- The user's own custom actions [run on the Mac](https://www.superlogical.com/rex/docs/reference/lua) even for a remote session, so they would handle folder names and other data from inside.
- The clipboard setting only covers reading. A program inside can probably write to the Mac's clipboard, as in any pane (*inferred*).

**What it doesn't protect.** Everything inside shares one sandbox. Any agent can read the model login, change another agent's files or the saved launch settings, and send data to the internet. It protects the Mac, not the agents from each other.

## Does our design work unchanged?

| | Shape A [C1] | Shape B, agent run with `podman exec -it` in an outside pane [C6] |
|---|---|---|
| **Rex session from `REX_BLOCK`** | Works, also in hidden panes | Only if the launcher first makes an inner rex session and passes in the ID of a pane there |
| **Start a hidden subagent** | Works | Works, and it stays inside |
| **Status, exit notice** | Works | The agent's own status also reaches the outside pane |
| **Peek beside the starter, hide** | Works | **The peek opens inside, where nobody sees it** |
| **Typing** | Works | Works for the agent |
| **When the agent's pane is closed** | – | The agent ends, but **its subagents keep running** |

**Peeking in shape B**
- **With rex's own tools:** rex has no terminal client. `rex block stream` answers "not implemented". From the Mac, `rex capture` and `rex send` worked on an inner pane [C4], so a pane could show a repeated snapshot (*inferred*). Or the user connects to the inner session, as in shape A.
- **With an unofficial client:** `rex-tui`, from [rex-ox](https://github.com/zzwong/rex-ox), run inside through `podman exec -it`, showed the inner session in one outside pane. Peek, hide and typing worked [C5]. The agent's status no longer reached the outside pane. It would also let a shape A user work without connecting the Rex app at all. But the project is three weeks old, with 3 stars and one main author, so I wouldn't build on it.

**Reports in shape B** need a shared message folder, which the podman report found to work if each message is a new file [P3].

## How the user connects

| Option | Port on the Mac | Notes |
|---|---|---|
| **SSH through `podman exec`** | **None** | Tested [C4]. 0.2 to 0.5 seconds per command |
| **`ssh -L` to a socket file** | **None.** Only the user's account can open the file | Tested [C4]. The tunnel must stay running |
| SSH on a `127.0.0.1` port | Yes, but it needs the key | What [rexbox](https://github.com/acoyfellow/rexbox) does |
| Rex's own port, `--allow-anonymous` | Yes, **open to every program on the Mac** | Avoid [P8] |
| [Tailscale](https://www.superlogical.com/rex/docs/linux/remote-access#built-in-tailscale) | None | Makes the container a device on the user's tailnet, run by sandboxed code (*inferred*) |
| Pairing | None | Goes through a relay, and pairs the user's device with the container |
| A `rex-net-…` plugin around `podman exec` | None | Rex supports such plugins, but I found no documentation for writing one |

The first one needs an SSH server in the image, a key, and this in `~/.ssh/config`. Then `rex -S ssh://pi-box ls` works. I used a separate config file, so the user's wasn't changed.
```
Host pi-box
  User dev
  IdentityFile ~/.ssh/pi-box
  ForwardAgent no
  ProxyCommand podman exec -i pi-box /usr/sbin/sshd -i -f /home/dev/.ssh/sshd_config
```
- Rex itself turns SSH agent forwarding off [C4].
- `rex -S` changes no settings, but it keeps the address of the inner socket in a small file in rex's state folder [C4].

**What existing projects do**
- **[Glade](https://github.com/getglade/glade)** puts an SSH gateway in front, and can reach each container through `docker exec`, so nothing inside listens on a network. Anyone who reaches the gateway can use it.
- **rexbox** opens SSH shells as panes in the Mac's rex session, and each box is also a rex host.
- **[discobox](https://github.com/discobox-ai/discobox/blob/HEAD/pkg/rexrelay/methods.go)** filters what a client may send to a box, including `client.perform`. That is the other direction from the risk above. None of the three mentions the app's Remote Control setting.

## The filesystem

With the checkout cloned inside, nothing is mounted from the Mac.

- **Hidden replaced files and lost branch history:** gone. 25 commits inside, each fetched at once, all arrived [C8].
- **Git config that runs commands outside:** gone with `git fetch`. Settings and hooks I planted inside didn't run on the Mac [C8].
- **`/Volumes` can't be mounted:** no longer matters, since git goes through `podman exec` (*inferred*).
- **Getting work in and out:** `git push pi-box:repo` and `git fetch` over the same SSH entry. `rex cp` copied files both ways [C8].
- **Reviewing:** fetch, then read the diff on the Mac before checking the branch out. A fetched branch can still hold a `.pi/` folder or scripts that run once they are used.
- **Editing:** simplest in a pane inside, such as Neovim. VS Code can connect over SSH, but [its extension page warns](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh) that "a compromised remote could use the VS Code Remote connection to execute code on your local machine".

| What happens [C2] | Container's own filesystem | Home folder in a named volume |
|---|---|---|
| Stop, or a crash, then start | Everything kept | Everything kept (*inferred*) |
| Container removed and made again from the same image | **All lost**, including commits not fetched | Files, pi sessions and rex sessions came back, and pi was resumed |
| Image rebuilt | All lost | Files and pi sessions kept. **Rex starts empty if `/etc/machine-id` changed**, because [it ties its state to that ID](https://www.superlogical.com/rex/docs/linux/server-modes#shared-home-directories) |

So use a named volume, and set a fixed machine ID in the image.

## Living with it
- **Restarts [C2].** After a stop or a kill, rex brought its panes back, hidden ones too. A pi started without flags was resumed in the same pi session. One started with flags, or without its token, came back as an idle shell, as on the Mac.
- **The restart escape is gone.** A resumed pi was still inside [C2]. Rex must not run as root, or it [resumes nothing](https://www.superlogical.com/rex/docs/features/session-restore#when-a-program-doesnt-resume).
- **After the VM or the Mac restarts,** the user must run `podman start`. The service that would do it is disabled in this VM.
- **Memory [C7].** 511 MB for five idle pis and the rex server, so about 100 MB per pi. The VM had about 760 MB free. That is enough for perhaps six idle pis, but not for builds (*inferred*).
- **Setup.** The image was `node:26-trixie-slim` with git, an SSH server, rex's official Linux build and pi: 732 MB. The user installs their extensions and settings again inside.
- **Logins** (read, not tried). `pi-claude-bridge` uses Claude Code's login. Its SDK lists a Linux build, so a normal install inside should fetch it (*inferred*). Claude Code takes a token from `claude setup-token` in [`CLAUDE_CODE_OAUTH_TOKEN`](https://code.claude.com/docs/en/authentication), or stores a login in a file inside. `gh` and `git push` need logins too. Every agent inside can read them all.

## Cost to the extension, and #6

- **A: nothing to build.** The extension only has to run on Linux and not assume a Mac.
- **B: little in the extension.** The launcher script has to start the container, its rex server and a first pane, and remove it all when the agent closes. It suits one risky agent, if nobody needs to peek at its subagents.

**Recommendation**
1. **Keep the v1 rule** that a role with a `launcher` can't start subagents. Shape B could lift it later without request files, but without peeking.
2. **Add a short README note about shape A.** Suggested text: "To sandbox everything, run your whole rex session in a container and connect over SSH. Turn off Remote Control in the Rex app first, or put a filter in between, because programs in the container can otherwise control it. All agents in the container share one sandbox."
3. **Do the check below before publishing that note.** Until then, only the `rex` command is a tested client.

## Corrections to the earlier reports

- **The podman report's option (c) doesn't need an open port.** It left SSH untried, and SSH works.
- **"Approach 3's request is still needed" with an inner server** is only true if the subagents must be visible in the outside rex session.
- **The rex report's list of methods that lead outside lacks `client.perform`.** A filter must refuse it too.

## Not determined

**How the real Rex app behaves.** To try it by hand, with a throwaway container and the SSH entry above:
1. Turn off Settings > General > Client Info > Remote Control. Choose **Add Remote Host…** and enter `ssh://pi-box`.
2. In a pane inside, run `rex client ls`, then `rex -C <label> do client.sidebar.toggle`. It should be refused.
3. Turn Remote Control on and repeat. If the sidebar moves, code inside can control the app.
4. Inside, run `printf '\033]52;c;dGVzdA==\a'`, then paste on the Mac. "test" means it can write the clipboard.
5. Bind a key in `~/.config/rex/init.lua` inside, reload, and press it in the app. Nothing should happen.
6. Click a card, peek and hide, then remove the host and restore the setting.

**Also open:** clicking cards through any client, a real model or login inside, Tailscale and pairing, a restart of the VM, Docker, and use over a long time.

## Experiments

All used pi's fake model and a small test extension. The Mac side used a separate rex server and client with a temporary home folder. Everything was removed.

- **C1:** an assistant pi inside started a subagent, which started another. Checked the marker, status, peek, typing, hiding and exit.
- **C2:** stopped and killed the container, removed it with and without a volume, and changed its machine ID.
- **C3:** a script posing as the app, connected through a forwarded socket, logged requests from a sandboxed pi and from `rex`.
- **C4:** `rex` on the Mac over SSH through `podman exec`: list, start, read, type, peek, status and exit. Also through a forwarded socket.
- **C5:** `rex-tui` 1.15.2 in a container without a network. Its checksum and GitHub build record were verified.
- **C6:** an agent pi in an outside pane through `podman exec -it`, with an inner rex session: subagents, escape attempts, a peek, and closing the pane. I used the `rex` command in place of an assistant pi, and didn't test reports.
- **C7:** the network from inside, and the memory of five pis.
- **C8:** pushed a repository in, committed 25 times with a fetch after each, planted git settings and hooks, and copied files with `rex cp`.
