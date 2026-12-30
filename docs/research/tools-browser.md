# A browser for an agent

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) Terms follow `GLOSSARY.md`.

Checked on 2026-12-30 with agent-browser 0.45.1, Chrome for Testing 159.0.8154.112, podman 6.2.1 (rootless, arm64, a VM with 2 GB), pi 1.12.0 and macOS 27. Playwright 1.66.1, `@playwright/cli` 0.1.27, `@playwright/mcp` 0.0.88 and `chrome-devtools-mcp` 1.17.0 were only read.

**Tested**: I ran it. **Read**: from source or docs. **Inferred**: my conclusion.

## The answer

1. **The browser can run in the agent's container.** `agent-browser` is an ordinary command, so the agent uses it through `bash`. It needs no extra tool, no trusted-tools entry and no special container rights (tested).
2. **Use the small build, `chrome-headless-shell`.** With 600 MB of memory, it handled four real sites. Full Chrome hung on two of them (tested).
3. **A browser on the Mac undoes the container.** Even with a fresh profile, whoever controls it can read the Mac's files, write files into a folder it chooses and open services on the Mac's `localhost` (tested). A fresh profile only removes the user's logins.
4. **Screenshots reach the model** through the prototype's `read` (tested).

**Recommendation for v1: optional in the image, off by default.** No browser on the Mac.

## The tools

| | `agent-browser` | Playwright | Chrome DevTools |
|---|---|---|---|
| Command for `bash` | Yes, a native program | Yes, [`playwright-cli`][pwcli], needs Node | Yes, [`chrome-devtools`][cdtcli], needs Node. Its docs call it useful for scripts and debugging |
| MCP server | [`agent-browser mcp`][abreadme] | `@playwright/mcp` | `chrome-devtools-mcp` |
| Background process | Starts itself, stops after [1 hour idle][abreadme] | The same, [1 hour][pwcli] | Starts itself, [runs until `stop`][cdtcli] |
| Connects to a running browser | [`--cdp`, `--auto-connect`][abcdp] | [`attach --cdp`, or a browser extension][pwcli] | [`--browserUrl`, `--autoConnect`][cdtconf] |
| Linux arm64 | Yes, since [0.45.1][abchange] | [Yes][pwreg] | Uses an installed Chrome, or the headless shell ([tested later](tools-mcp-frontend.md)) |

All three speak the same protocol to the browser (CDP). So what a browser exposes doesn't depend on which one is used.

**Chromium for Linux arm64** exists as:
- Chrome for Testing, both full and headless shell ([version list](https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json)). `agent-browser install` downloaded the full one (tested). It doesn't offer the headless shell, so the image has to download that itself.
- Debian's `chromium` package. Version 156 when I looked, so behind Chrome's 159 (read).
- Alpine's `chromium` package, 159 in edge (read). The prototype's image is Alpine. Chrome for Testing is built for glibc, so it probably needs a Debian-like image (inferred).

## In the container

I called everything as the prototype's `bash` does, with the same wrapper around `podman exec`. Opening a page, taking a snapshot, clicking and taking a screenshot all worked. After the first start, a command took about 0.1 seconds, most of it podman.

**Image size** (tested, on top of `node:26-trixie-slim` with git and ripgrep, 395 MB):

| Added | Size |
|---|---|
| `agent-browser` itself | 25 MB |
| Headless shell, with libraries and two fonts | 531 MB (295 + 236) |
| Debian's `chromium` | 705 MB (built, not run) |
| Full Chrome through `agent-browser install --with-deps` | 853 MB |

**Memory**, with a limit of 600 MB and no swap (tested). The numbers are what can't be freed; the file cache comes on top.

| | Headless shell | Full Chrome |
|---|---|---|
| Small local page | 91 MB | 243 MB |
| react.dev, GitHub, a long Wikipedia article, a news site | 191 to 268 MB. Opening, snapshot and screenshot worked on all four | GitHub and Wikipedia hung for 60 seconds. Memory ran out once and a process was killed |
| The same sites, screenshot of the whole page | Worked on two, hung on Wikipedia and the news site | Failed on react.dev, worked on the news site |

- **600 MB is enough for the headless shell, but not for full Chrome.** This includes two tiny Node servers, not a real dev server or build. With about 900 MB free in the VM, only two or three agents can use a browser at once, if nothing else runs beside it (inferred). With a dev server or performance traces, one agent needs about 1 GB ([frontend report](tools-mcp-frontend.md#both-together-and-memory)).
- **A browser that runs out of memory doesn't fail cleanly.** It kept the VM's processors busy (load of 20), and `close` didn't finish within 20 seconds. Removing the container ended it.

**`/dev/shm`:** podman gives 63 MB. Below 256 MB, `agent-browser` adds `--disable-dev-shm-usage` itself ([source][abshm], tested). Nothing to set.

**Chromium's own sandbox** (tested):
- As root, Chromium refuses to start without `--no-sandbox`.
- As a normal user its sandbox works, with podman's default rights and seccomp profile.
- But `agent-browser` [always adds `--no-sandbox` in a podman container][absandbox], for any user. To keep the sandbox, something else has to start Chromium, and `agent-browser` connects with `--cdp` (tested).
- Without that sandbox, one bug in Chromium's page engine is enough for a hostile page to get what the agent's `bash` already has: the clone, the network and any key in the container. The container is the only wall. Playwright takes [the same position][pwsec].

**Background processes** (tested):
- The browser survives between separate `podman exec` calls, with its tabs. So does a dev server started with `&`.
- It also survives a timeout, and so probably Esc, which stops commands the same way. But its background process finishes the interrupted command first: after I aborted a 60-second wait, the next command took 58 seconds.
- `close` removes the processes and the temporary profile. Without `--init`, dead process entries pile up, so the container needs `--init`.
- If the background process is killed with `kill -9`, its Chromium keeps running and the next command starts a second one. Removing the container cleans up everything.

## Screenshots

- `agent-browser screenshot shot.png`, then `read shot.png`. In a real pi with the prototype's extension and the fake model, the image was in the request to the model, unchanged at 1280×720 (tested).
- `pi-claude-bridge` 0.13.4 passes images in tool results on (read, `src/extract-tool-results.ts`).
- Pi shrinks images to 2000 pixels per side (`dist/utils/image-resize-core.js:11`). A whole page of 1280×8883 became 288×2000, which is too small to read (tested). Agents should capture one screen at a time.

## A browser on the Mac

I used an installed Chromium-based browser (version 160) with an empty profile in my scratch folder, controlled over CDP. I didn't touch the user's own profile, so that column is read or inferred.

| Reach | Fresh profile | The user's profile | What closes it |
|---|---|---|---|
| Logged-in sites and cookies | No | Yes. `--profile <name>` [copies the profile and stays logged in][absessions] | **A fresh profile really closes this** |
| Mac files through `file://` | **Yes** (tested) | Yes | I found no Chromium flag. The tools' own blocks are [not a wall][cdtconf] |
| Writing files | **Yes, into a folder the controller chooses, replacing existing files** (tested). A dot at the start of the name is dropped | Yes | Nothing found |
| Uploading a Mac file to a page | **Yes** (tested) | Yes | Nothing found |
| The Mac's `localhost` | **Yes** (tested) | Yes | A proxy flag blocked it, but the controller opened a new context without the proxy and got through (tested) |
| The local network | Yes (inferred) | Yes | The same. Chrome's [local network prompt](https://developer.chrome.com/blog/local-network-access) covers requests made by public sites, not pages opened directly (inferred) |
| Installing an extension | Yes (tested) | Probably | Nothing found |

- **The debugging port has no password.** From a container on podman's default network, `agent-browser --cdp` connected to it and read a file on the Mac. The `blackhole` route from the [podman report](https://github.com/TxHawks/pi-rex-subagents/blob/research/sandboxed-subagents/docs/research/sandbox-podman.md) blocked this (tested).
- **Writing files can become running commands,** for example through a file that macOS starts at login (inferred).
- **`agent-browser` on the Mac is worse than the browser alone.** Its caller can choose which program to start with `--executable-path` (read), so an agent that may pass any argument can run anything (inferred).
- **The user's running browser:** Chrome asks for permission [at each connection](https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session), then gives access to [all windows of the profile][cdtadv]. Playwright's extension is narrower: it controls only chosen tabs and the ones it opens, but can [read the browser's cookies][pwext].
- **Domain lists:** Playwright says its lists [guard against mistakes, not attacks][pwsec]. `agent-browser --allowed-domains` did refuse `file://` (tested), but the agent sets that flag itself.
- **Can it open the container's dev server?** Not at the container's own address. A published port works, if the server listens on `0.0.0.0` (tested).

To make this safe, we would have to write our own tool with a few fixed actions and a filtering proxy, and keep both working. The container already gives that for free.

## A separate browser

The command stays in the agent's container and connects to a browser elsewhere with `--cdp`. **Not worth it for v1.**

- **Browser in its own container:** if it [shares the agent's network](https://docs.podman.io/en/latest/markdown/podman-run.1.html), `localhost` is the same for both, and it gets its own memory limit. That fixes the memory problem and keeps the agent's image small. But it is a second container to start, watch and remove. Not tested, because only one test container was allowed at a time.
- **Remote service:** `agent-browser` supports several. It needs a key inside the container, pages go to another company, and it can't open the agent's dev server without a tunnel (inferred).

## Watching and taking over

- **Live view:** `agent-browser dashboard start` shows the page and accepts clicks and keys. It listens on `127.0.0.1` inside the container, so a published port doesn't reach it.
- **A small tunnel does:** a listener on the Mac that runs one `podman exec` per connection, about ten lines. Through it the dashboard loaded, and a click I sent to the live view reached the page (tested). It works at any time and with any port.
- **The agent's dev server** opens in the user's own browser through the same tunnel, also when it only listens on `127.0.0.1` (tested). A published port must be chosen when the container is created. The page is then the agent's code in the user's browser, as with any dev server.
- **A visible window** would need full Chrome and a display in the container (inferred). Skip it.

## Cost and exposure

| Option | Cost | Exposes |
|---|---|---|
| **Headless shell and `agent-browser` in the container** | About 560 MB of image, updates for Chromium's security fixes, `--init`, 100 to 300 MB of memory while in use (more with traces, or a dev server beside it), a few lines telling the agent how to use it | Nothing beyond what `bash` in the container already reaches, but a hostile page could reach it too. It starts without logins, and any login given to it can be read by everything in the container (inferred) |
| Full Chrome in the container | About 880 MB, and more than 600 MB of memory | The same |
| Browser on the Mac, fresh profile | A trusted-tools entry, a published port or tunnel to the dev server | The Mac's files (read and write), `localhost`, the local network |
| Browser on the Mac, user's profile | The same | All of that, plus every site the user is logged in to |
| Browser in a second container | Starting, watching and removing it | The same as in the agent's container |
| Remote service | An account, a key in the container, a tunnel | The key and the pages, to that company |

## Recommendation for v1

1. **Leave the browser out of the default image, and make it an option.** It more than doubles the image, and many agents don't need it. In [the CLI report](tools-cli.md)'s design, the option is a few lines in a project's own Containerfile. The default image has no Node, so take `agent-browser` from its [GitHub release](https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.1) (read), or from npm if the project adds Node anyway. If most of the user's agents work on web pages, putting it in the default image is also safe. The only cost is size and memory.
2. **When it is on:** `chrome-headless-shell` with `AGENT_BROWSER_EXECUTABLE_PATH` set to it, `agent-browser` 0.45.1 or later, two fonts, `--init`, and at least 600 MB, or about 1 GB with a dev server or traces.
3. **Tell the agent three things:** use `agent-browser skills get core` to learn it, avoid `screenshot --full`, and run `close` when done.
4. **Don't offer a browser on the Mac.** If the user lists one as trusted, the setting should say that this gives the agent the Mac's files, not just a browser.
5. **Leave the tunnel for later,** unless the user wants to open agents' dev servers in v1. It is small and needs nothing prepared in advance.

## Not determined

- A large dev server or a build beside the browser (a small Storybook is in the [frontend report](tools-mcp-frontend.md)), several agents with browsers at once, and x64.
- `playwright-cli` in a container, and Chrome for Testing on Alpine.
- Whether a real model handles this well. I used pi's fake model.
- The user's own profile, by choice.

[abreadme]: https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/README.md
[abchange]: https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/CHANGELOG.md#L30
[abcdp]: https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/docs/content/docs/cdp-mode.mdx
[abshm]: https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/cli/src/native/cdp/chrome.rs#L2467
[absandbox]: https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/cli/src/native/cdp/chrome.rs#L2386-L2420
[absessions]: https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/docs/content/docs/sessions.mdx#L89
[pwcli]: https://github.com/microsoft/playwright-cli/blob/030f1f2d2e9462631507ec8a4957d79d5f9ae5c5/README.md
[pwreg]: https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/src/server/registry/index.ts#L182
[pwsec]: https://github.com/microsoft/playwright-mcp/blob/75f4181ec2bb2517c8483f28540f4d7805a589e8/SECURITY_MODEL.md
[pwext]: https://github.com/microsoft/playwright/blob/main/packages/extension/README.md
[cdtcli]: https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/c60bef609dba73193c03dae940c9dddcc22d33a9/docs/cli.md
[cdtconf]: https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/c60bef609dba73193c03dae940c9dddcc22d33a9/docs/configuration.md
[cdtadv]: https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/c60bef609dba73193c03dae940c9dddcc22d33a9/docs/advanced-usage.md#L115
