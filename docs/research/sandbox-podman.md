# Podman as a launcher

Follow-up to [the first report](sandboxed-subagents.md) for [#11](https://github.com/TxHawks/pi-rex-subagents/issues/11). The decision belongs to [#6](https://github.com/TxHawks/pi-rex-subagents/issues/6). Terms follow `GLOSSARY.md`.

Checked on 2026-12-29 with podman 6.2.1 (its Linux VM uses the `libkrun` provider, 2 GiB of memory), rex 1.1.0-preview.4 on the Mac and in the container, pi 1.12.0, Node 26 and macOS 27.2.1.

**How claims are marked**
- **[P1]**–**[P9]**: tested, listed [at the end](#experiments).
- `pi:` is a path inside `@earendil-works/pi-coding-agent@1.12.0`, `ps:` a path inside `pi-subagents@0.91.0`. Links go to docs, source or issues. All of these were read, not run.
- *Inferred*: my conclusion, not tested.
- "Outside" means on the Mac, not in a container. "Marker" means a file that only something outside should be able to create.

## Summary

1. **It works in a hidden rex pane.** Status, typing, resizing, peeking and exit codes all came through.
2. **It closes the rex escapes almost by itself.** A container can't use the rex socket, even if the socket is mounted, and rex never saw a pi it could resume.
3. **By default, it can reach every network service on the Mac's own `localhost`.** If rex listened there, that would be an escape. One podman network setting closes it.
4. **A container can outlive its pane.** This happens when pi is stuck or the podman client is killed. A small addition to the launcher script fixes it.
5. **Sharing a git checkout with the Mac is unsafe today.** A known bug hides files the Mac has just replaced, for up to 5 seconds. In my test, a commit made in that window dropped the branch's history.
6. **It doesn't work on this machine as it is.** The VM can't see `/Volumes/code`, and the model provider in use here is installed as a Mac program with a Mac login.
7. **For subagents, a new container from the same launcher (b) is the simplest.** It still needs the first report's approach 3, where the sandboxed pi asks its starter.

**The recommendation for #6 doesn't change:** in v1, a role with a `launcher` can't start subagents.

## Running pi in it

The parts below were each tested, but not all in one command:
```sh
podman network create --route 192.168.127.0/24,blackhole pi-net   # once
podman run --rm -it --init --name <unique> --memory 500m --network pi-net \
  -e TERM -e COLORTERM -e TERM_PROGRAM -e ANTHROPIC_API_KEY \
  -v <checkout>:<checkout> -v <common git folder>:<common git folder> \
  -v <message folder>:<message folder> -v <pi config>:<pi config> \
  -e PI_CODING_AGENT_DIR=<pi config> -w <checkout> <image> pi …
```

- **Image:** `node:26-trixie-slim`, plus git, ripgrep, procps and pi from npm. It took 16 seconds to build and is 538 MB [P1]. Pi's docs have a similar Docker recipe (`pi:docs/containerization.md`).
- **The launcher must be a script.** Podman passes no environment variables on, and Mac paths to `pi` or `node` don't exist inside [P1]. The script has to know every folder and variable the extension uses. `pi-subagents` documents such a list (`ps:docs/agents.md:377-382`).
- **`/Volumes/code` can't be mounted.** `podman run` fails with "no such file or directory" [P1]. The VM only sees `/Users`, `/private` and `/var/folders`. `podman machine set --volume` can change that (its `--help`), but I expect it needs a VM restart, which stops the user's other container (*inferred*).
- **Use the same paths inside as outside.** An outside pi could then continue a pi session from the container. With the checkout at `/workspace`, pi asked to fork it instead, and git inside listed the real worktree as ready to be pruned [P2].
- **Git worktrees** need the common git folder mounted too. Without it, git says "not a git repository". With it, commits worked and files belonged to the Mac user [P2].
- **Terminal:** resizing and Shift+Enter worked. Without `COLORTERM`, pi drops to 256 colours [P1].
- **Native parts:** Mac programs fail with "Exec format error" [P1], so extensions need their Linux builds. Pi ships its own, so mounting the Mac's pi install read-only also worked [P1].

**Credentials.** Everything in the container can read what you pass in.
- An API key can be passed by name, as above. That keeps its value off the command line.
- For a pi login, mount the folder and not just `auth.json`. Pi rewrites that file (`ps:docs/agents.md:386`), and replacing a single mounted file failed with `EBUSY` [P1].
- `pi-claude-bridge`, used on this machine, uses Claude Code's login, which macOS keeps in the Keychain ([docs](https://code.claude.com/docs/en/authentication)). It would need the Linux build and a token from `claude setup-token` in `CLAUDE_CODE_OAUTH_TOKEN` (*inferred* from the same page).

### Shared files

| Between the Mac and a container | Result [P3] |
|---|---|
| New file written on the Mac | Seen in about 20 ms by listing the folder. **`fs.watch` never fires** |
| New file written in the container | Seen in about 12 ms, and `fs.watch` fires |
| File rewritten in place on the Mac | Seen in about 10 ms |
| **File replaced on the Mac** (written, then renamed over) | **"No such file" for up to 5 seconds** |
| Unix sockets | Refused in both directions. They work between two containers |

- The replacement problem is a [known, open libkrun bug](https://github.com/libkrun/libkrun/issues/888). It reports the same for podman's other Mac provider, for up to about 1 second.
- **Git replaces its files this way.** After each commit on the Mac, git inside said "No commits yet". When I committed inside at that moment, the branch ended up holding only that commit [P3]. **Messages are fine** if each one is a new file name and the container checks the folder on a timer.

## The rex socket and the restart escape

| Route | Result |
|---|---|
| Rex socket or its folder mounted | Connection refused [P4] |
| Network, default settings | `host.containers.internal` reaches services on the Mac's `localhost`. A test rex server listening there with `--allow-anonymous` **ran a command outside and wrote the marker** [P4] |
| Network, with the `blackhole` route above | Blocked. The internet still works [P4] |
| Resume after a rex restart | Rex had no record of pi. The pane came back as an idle hidden shell [P5] |
| Resume, with the token passed in and a forged report | Rex answered `program_differs`, because the pane's program is podman [P5] |

- The user's rex server has no network listener, so a container has no route to it. Removing `OSC7577_TOKEN` isn't needed here, but does no harm. A user's own [`detect` rule](https://www.superlogical.com/rex/docs/customize/resume-rules) for podman could still bring a pane back.
- **The VM's own controls are reachable too.** From a container I could read the VM's state and its list of published ports, without a password [P4]. The same addresses can [stop the VM](https://github.com/libkrun/krunkit/blob/main/docs/usage.md) and [publish ports](https://github.com/containers/gvisor-tap-vsock#api). I didn't try either. The `blackhole` route blocks both addresses.

## Closing and crashing

| What happens | The container |
|---|---|
| Pane closed, pi idle or working | Gone within 1 second [P6] |
| **Pane closed, pi stuck in a loop** | **Keeps running.** An outside pi in the same state was killed within 1 second [P6] |
| **Podman client killed** | **Pi keeps running and still answers.** `podman attach` got it back [P6] |
| Rex server killed | Gone if pi is healthy, keeps running if it is stuck [P6] |
| Pi crashes or runs out of memory | Removed. Rex gets the exit code: 1, 133, 134 or 137 [P6] |

- The cause: podman passes on the "terminal closed" signal, but it [can't pass on a forced kill](https://docs.podman.io/en/latest/markdown/podman-run.1.html). `--init` didn't help [P6].
- **Fix:** the launcher script starts a watcher that runs `podman rm -f <name>` once the client is gone. It must run in its own process session, because rex also ended a plain background process. With that, every case I tried was cleaned up within about 2 seconds [P6].

## Subagents, three ways

In all three, the sandboxed pi has no podman and no rex, so it must ask its starter outside. Peeking worked in all three [P7, P8].

| | (a) `podman exec` into the same container | (b) New container, same launcher | (c) Rex server inside, as a host |
|---|---|---|---|
| **Contained?** | Yes. It can't get more than its starter has | Yes, if the starter reuses the requester's launcher and folder | Yes |
| **To build** | The request, a second "join" command per launcher, and a watcher that kills the right process inside | The request. The launcher script stays the same | The request, a server per container, host entries and retries |
| **When the starter's pi quits** | All its subagents end too, with exit code 125 | They keep running, and the extension must close them | They keep running with the server (*inferred*) |
| **Stuck pi, pane closed** | Keeps running without the watcher | Keeps running without the watcher | **Killed**, because the inner server does it |
| **Extra memory** | About 90 MB per pi, within one shared limit | About 90 MB per pi, each with its own limit | The same, plus 16 MB for the server |

- **(a) is contained by construction**, which removes two of approach 3's checks. But the extension would need to know about containers, and a subagent can see and stop its starter's process. **(b) treats the launcher as any other command**, so it also fits other sandboxes.
- **(c) adds the most and gains the least.** The rex socket can't cross into the VM, so I had to publish a network port that lets anyone in. Any program on the Mac could use it, and so could any container without the `blackhole` route (*inferred*). When the container died, its panes stayed listed as unavailable [P8]. SSH might avoid the open port, but I didn't try it.

## What could still escape

- **Git run outside, in a checkout the container can write.** A container changed the shared git config, or the worktree's `.git` file, and the next `git status` on the Mac ran its command [P9]. Mounting those files read-only wasn't enough: it could still redirect git through the worktree's `commondir` file, or rename the folders around the protected files. With the whole common folder read-only, reading works but commits fail.
- **A container breakout reaches the Mac's files.** The VM account behind the containers can write to the Mac home folder [P9], so the VM is not a second wall.
- **The local network,** including the Mac's own address on it (*inferred*).

## What it costs the user

- **Memory:** about 90 MB per idle pi in the VM, plus 34 MB for each podman client on the Mac [P7]. The VM had about 950 MB free and no swap, so perhaps eight idle pis fit, and fewer once they run builds (*inferred*). Always set `--memory`, or one container can starve the others.
- **Start time:** 0.7 seconds until pi is ready, against 0.24 outside, or 0.44 with `podman exec` [P7].
- **Upkeep:** a new image for each pi release, unless the Mac's install is mounted, plus Linux builds of every extension.

## Would Docker behave the same?

From its docs and source only:
- **Better:** Docker Desktop [shares `/Volumes` by default](https://docs.docker.com/desktop/settings-and-maintenance/settings/). Its [release notes](https://docs.docker.com/desktop/release-notes/) (4.85.0) mention containers noticing changes made on the Mac, so `fs.watch` probably works (*inferred*).
- **The same:** [`host.docker.internal`](https://docs.docker.com/desktop/features/networking/networking-how-tos/) reaches the Mac. The client [passes on signals](https://github.com/docker/cli/blob/master/cli/command/container/run.go), but can't pass on a forced kill, so stuck or orphaned containers are likely too (*inferred*).
- **Unknown:** whether it hides replaced files. [Rancher Desktop does](https://github.com/rancher-sandbox/rancher-desktop/issues/11441), for up to 1 second.

## What this changes in the first report

- **"The launcher must block the rex socket" is incomplete.** It must also block the Mac's `localhost` if rex listens there.
- **The `.git/config` gap is wider than described.** It includes a worktree's `.git` and `commondir` files, and the extension could trigger it itself if it runs git to fill in a card.

## Recommendation

1. **Keep the first report's recommendation,** and don't ship or suggest a podman launcher in v1. The sandbox is stronger, but approach 3 is still needed, and the file bug alone can damage a branch.
2. **Three cheap choices keep it possible later:** start plain `pi` rather than a full path, give every message a new file name and don't rely on `fs.watch` alone, and don't run git outside in a sandboxed pi's checkout.
3. **If it is needed later, build (b)** with the watcher and the `blackhole` network, and give each container its own clone instead of a shared worktree.

## Not determined

- A real model provider or login inside the container, Docker in practice, and podman's other Mac provider.
- Large repositories, a sleeping Mac, a restarted VM, and whether the VM's control addresses really accept changes from a container.

## Experiments

All used a separate rex server, temporary folders and pi-ai's fake model. Everything was removed afterwards, and the scripts were not kept.
- **P1:** built the image, ran pi in hidden panes, and tried colours, resizing, keys, both pi installs, a Mac program, a replaced single-file mount and a `/Volumes` mount.
- **P2:** mounted a bare repository's worktree at the same path and at `/workspace`, and opened the container's pi sessions from outside.
- **P3:** timed new, rewritten and replaced files, tried sockets, and committed on both sides.
- **P4:** tried the rex socket through mounts, and a second test rex server over the network, with and without the `blackhole` route. Only read from the VM's control addresses.
- **P5:** read rex's resume records without the token, with it, and with a forged report, then restarted the server.
- **P6:** closed panes, killed clients and the rex server, and crashed pi, with healthy and stuck pis, with and without the watcher.
- **P7:** ran subagents with `podman exec` and as new containers: peek, type, close, kill, quit the starter, and measured memory and start time.
- **P8:** ran rex for Linux in a container and added it as a host: start, peek, type, exit codes, a stuck pi, then killed the container.
- **P9:** changed git's files from a container and ran git outside, with several read-only mounts. Checked what the VM account can write.
