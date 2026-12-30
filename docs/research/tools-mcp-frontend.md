# Frontend MCP servers for an agent: Chrome DevTools, Storybook and others like them

**A worked example, not a list of what v1 supports.** It tests [the general mechanism](tools-mcp.md#one-mechanism-for-any-server-in-the-container) with servers that a frontend project may need. Other projects need others.

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) It builds on [the MCP report](tools-mcp.md) and [the browser report](tools-browser.md). Terms follow `GLOSSARY.md`.

Checked on 2026-12-30 with pi 1.12.0, podman 6.2.1 (arm64), `chrome-devtools-mcp` 1.17.0, `chrome-headless-shell` 159.0.8154.112, Storybook and `@storybook/addon-mcp` 11.1.2, and Node 24.

**Tested**: I ran it, in one container limited to 600 MB, mostly through a real pi on the Mac with its fake model. **Audit**: tested the same way in a later check of this report. **Read**: from source or docs. **Inferred**: my conclusion. `mcp:` is a path inside `@earendil-works/pi-mcp@1.12.0`.

## The answer

1. **Yes, servers in the container work well enough for v1.** Chrome DevTools and Storybook both worked through pi (tested).
2. **One mechanism is enough:** everything goes through `podman exec -i`. A stdio server is started that way. For a server with an address inside the container, my 13-line bridge of bash and `curl` is enough for Storybook, but not for every server. Pi's own client, connected from inside, is (audit).
3. **Pi's normal client must not call an address inside the container,** through a published port or a tunnel. The agent controls what answers there. A redirect made pi call a service on the Mac's `localhost`, and the reply reached the model (tested).
4. **Memory is the real limit.** A frontend agent needs about 1 GB, not 600 MB (inferred).
5. **Nearly all tools of both servers also exist as commands** for `bash`. Those need nothing from our extension. Other servers may have no such commands.

## Chrome DevTools MCP

It works with the headless shell, so full Chrome isn't needed (tested). This entry worked:

```json
{ "command": "chrome-devtools-mcp", "args": ["--headless", "--isolated", "--executablePath=/usr/local/bin/headless-shell",
  "--chrome-arg=--no-sandbox", "--filesystemRoot=/workspace", "--no-usage-statistics", "--no-performance-crux"] }
```

- **`--headless` and `--executablePath`:** without them it looks for an installed Chrome and fails (tested).
- **`--no-sandbox`:** needed as root. As a normal user it started without, which keeps Chromium's own sandbox (tested).
- **`--filesystemRoot`:** pi announces its Mac folder as the workspace. Without this flag, the server refused to write in `/workspace` (tested).
- **The others:** `--isolated` gives a subagent's copy its own browser profile (read). By default it sends usage data, and addresses from traces, [to Google](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/926947a31681253ff8630990582988e2a820ab73/docs/configuration.md).

**Results** (tested)
- A page served in the same container opened, and its screenshot was an image in the request to the model.
- A performance trace took 5 seconds and returned about 6,600 characters of text: load times, layout shift, and named problems to ask more about. The raw trace is saved only if the call gives a path.
- After `kill -9` of pi or of the server, Chrome was gone too. Only opening the DevTools window and installing extensions failed.

**Files.** Everything lands in the container:
- These [take a path](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/926947a31681253ff8630990582988e2a820ab73/docs/tool-reference.md): screenshots, snapshots, traces, network bodies, scripts and their output, Lighthouse reports, recordings, heap snapshots, `upload_file` and `install_extension`.
- Only `/tmp` and `--filesystemRoot` are allowed. `/etc`, and a link in the clone to it, were refused (tested). Without a path, Lighthouse reports, recordings and screenshots over 2 MB go to `/tmp`.
- **Long results are the exception.** Pi cuts them at 20 KB and saves the whole text on the Mac. A snapshot of react.dev was already longer. Copying the file in, as the prototype does for `bash`, worked (tested). `codemode` also saves images on the Mac and names that path.

**What it adds over `agent-browser`:** traces explained as text, Lighthouse, and heap snapshots. `agent-browser` [saves a trace as a file](https://github.com/vercel-labs/agent-browser/blob/e461e8e92fc8b90d1952259f52b0351045ee6594/docs/content/docs/profiler.mdx) for DevTools, but has its own commands for web vitals, React and accessibility (read). The same npm package also has a [`chrome-devtools` command](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/926947a31681253ff8630990582988e2a820ab73/docs/cli.md) with all these tools except `wait_for` and `fill_form`. It worked through `bash`, and `read` showed its screenshot to the model (audit). Its server and browser keep running between calls until `stop`, or until an `idleTimeout`. Subagents share them unless each sets `CHROME_DEVTOOLS_SESSION_ID` (read). The flags above can be in `~/.config/cd4a/config.json` in the image (audit).

## Storybook's MCP server

- **The official one is `@storybook/addon-mcp`.** It is [part of the dev server](https://github.com/storybookjs/storybook/blob/v11.1.2/docs/ai/reference/mcp-server.mdx), at `/mcp`. The project installs it, so the image needs only Node.
- **Needs:** the same version as Storybook, so 11.x, or 10.6.11 for Storybook 10. Version 11 supports [React, Vue 3, Angular, Svelte, web components and Solid](https://github.com/storybookjs/storybook/blob/v11.1.2/docs/ai/connect.mdx).
- **Tools:** `stories-preview`, `stories-changed`, `stories-find-by-component`, `review-create`, `docs-list`, `docs-show` and `docs-show-story` (tested). The `docs` tools need a components manifest, which Angular with Webpack doesn't have. `test-run` needs the Vitest addon, which by default uses Playwright's own Chromium (read).
- **Storybook recommends its skills over MCP.** They use `npx storybook tools`, with [the same tools](https://github.com/storybookjs/storybook/blob/v11.1.2/docs/api/cli-options.mdx), mostly without a dev server. Only `stories preview` and `review create` need one. `docs list` took 0.5 seconds (tested). The commands are marked experimental. They work without the addon, and in Storybook 10.6.11 too. Each call takes 110 to 160 MB for a moment (audit).

| Way to connect pi | Works? (tested) | Exposes |
|---|---|---|
| Published port | Only if Storybook runs with `--host 0.0.0.0`, because version 11 listens on `127.0.0.1`. The port is fixed when the container is created | What the Mac can reach, through a redirect (inferred, same client as below) |
| Tunnel: a port on the Mac, one `podman exec` per connection | Yes, about 90 ms per new connection | What the Mac can reach, through a redirect (tested) |
| Our bridge in the container | Yes, but not for every server. 0.1 s to start, 11 ms per call | Only the container. The same redirect did nothing (tested) |
| **Pi's client with our own `fetch`,** one `podman exec` per request | Yes, with every server below (audit). Not tried with Storybook | Only the container. The same redirect did nothing (audit) |
| `mcp-remote` in the container | Yes, but it needs Node and 30 to 60 MB | Only the container (inferred) |

Pi's client follows redirects (`mcp:dist/transports/streamable-http.js:351`), and shows the start of a failed answer to the model (`:393-398`).

**Other servers with an address** (audit)
- **The bridge worked** with `server-everything` 2.5.1 and FastMCP 4.2.12 (Python).
- **It failed with my test server** when an answer was spread over several lines, when the server required the `MCP-Protocol-Version` header, and when it refused requests that overtook `initialized`. Large answers to parallel calls got mixed up. One HTTP error ends the connection, and other running calls fail with it.
- **Pi's own client handled all of these.** `createMcpExtension` accepts a `createTransport`, and pi's `StreamableHttpTransport` accepts a `fetch`. Ours was about ten lines. Pi doesn't offer that class to extensions, so ours must bring `@earendil-works/pi-mcp` in pi's version.
- **That `fetch` must never connect on the Mac.** My first version did, because Node ignored one option. It needs a test of its own.
- Pi doesn't support the old SSE transport (read, its `docs/mcp.md`).

**What a server in the container can do to pi.** The agent can replace any server there, stdio or not.
- **Not possible in pi 1.12.0:** asking the user for input, opening an address that way, or using the model (audit). Pi doesn't open links or paths in results (read). Tool names always start with `mcp__<server>__`, so they can't replace `bash` (read).
- **Logins:** if pi sees a `url`, it offers `/mcp login`, and the server names the addresses. Give pi an entry without one, as the bridge does (read).
- **Still possible** (audit): new tools and descriptions at any time, which reach the model. Log lines in `mcp.log`, and files in the Mac's temporary folder, with a name from pi but content and ending from the server. Learning the path of pi's folder. **Control codes for the terminal,** in the name of a tool: refuse names with anything but letters, digits, `_`, `-`, `.` and `/`.
- **Copy in only the file in `details.fullOutputPath`.** The text of a result can name any file on the Mac.

**When the dev server isn't running** (tested with the bridge)
- **When pi starts:** pi tries once and gives up. So our extension checks the port before each prompt and after each `bash` call, and calls `pi.registerMcpServer` once it is open. The tools were ready for the model's next call. Until then the model gets "Tool not found", so the prompt should say when they appear.
- **Stopped later:** a call fails with "MCP connection closed". After a restart, the next call worked.
- **Several agents on port 6006** don't meet, because each container has its own network (inferred). But containers on one podman network can reach servers that listen on `0.0.0.0` (inferred).

## Both together, and memory

In one container, pi started Storybook, used its MCP server, opened a story in Chrome, took a screenshot, changed the component and saw the new colour. That took 488 MB. **Opening Storybook's whole interface, or recording a trace, was too much:** memory ran out, and Storybook or the Chrome server was killed (tested).

| Measured separately (memory that can't be freed) | MB |
|---|---|
| Storybook with one small component: first start, later starts | 300, 200 |
| Chrome DevTools MCP: before it opens a page, with one story, with Storybook's whole interface | 35, 170, 240 |
| The same after a trace and Lighthouse, and after a heap snapshot too | 310, 520 |

- **One frontend agent needs about 1 GB** (inferred): 300 and 310, plus `bash`, builds and file cache. Large projects, heap snapshots and `test-run` need more.
- **Podman's VM had 2 GB in total,** so it holds one such agent, perhaps two. The user has to give it more.
- **Each pi has its own Chrome server.** A subagent adds 35 MB, or about 150 MB once it opens a page. Sharing one browser saved only 50 MB for two (tested). Storybook itself is shared. On the Mac, each connected server costs 31 MB for podman's client.

## Where does a server belong?

1. **Does it work on the clone's files, processes or dev server?** In the container. Another example is [`next-devtools-mcp`](https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/mcp.mdx), which looks for a running Next.js server. The entry holds `command`, `args` and `env` as they are inside, or a `url` with `localhost` and the port. The user's Mac entry won't fit, because paths and flags differ.
2. **Does it only need a service or an account elsewhere?** Over the network, called from the Mac. The entry holds the server's name and allowed tools, and the address stays in the user's `mcp.json`.
3. **Does it need a Mac app, the user's browser or the screen?** Only the Mac can run it. Such a program can do whatever the user can, so refuse it unless the user lists its tools one by one. A server that is part of a Mac app, like [Figma's](tools-mcp-figma.md), is listed the same way.

A `localhost` address belongs to 1 if the project serves it, and to 3 if a Mac app does. Servers in the container need no list of allowed tools: they reach only what `bash` reaches. The agent can read any key they get.

**The clone's `.mcp.json`:** yes, the user can approve a server there by name, to run in the container. Our extension must read the file as text and use only `command`, `args`, `env` and `url`. It must pass the command and its variables as **one quoted argument** to `bash` in the container. Then `"!command"`, `${NAME}`, `~/` and `$(…)` stayed plain text. Passed on unchanged, `"!touch …"` ran on the Mac (both tested). With our own `createTransport`, pi doesn't expand them at all (read). A `url` may only be `localhost`, connected from inside.

## Cost for v1

- `createMcpExtension` with our own list of servers. Network servers already need it.
- Rewriting the command, with the wrapper that ends the server: a few lines (tested).
- For addresses: our own `fetch` and `createTransport`, and registering late, about 15 lines (tested with Storybook only).
- Copying long results in: two lines (tested). For images from `codemode`, pi gives the path only in the text, which a script can fake (read). So write the image itself into the container.
- Refusing tool names with control codes.
- A setting for these servers, and one for the memory limit.
- **Image:** the default one stays without Node. The user's Containerfile adds Node (145 MB, copied from the official Node image), `chrome-devtools-mcp` with `npm install -g` (12 MB), and the headless shell with libraries and fonts (531 MB). With Node there, `npx -y` works too, but downloads again in each container (read, MCP report).
- **Prompt size:** Chrome's 38 tools are about 38,000 characters in every request if they are `direct`. Pi's default, `codemode`, avoids that.

| Option | Cost | Exposes |
|---|---|---|
| **A. Commands through `bash`** | The image, and a few lines telling the agent | Nothing new |
| **B. Programs in the container** | The list above, without the `fetch` and late start | What a server can do to pi (above), and any key given to them |
| **C. Addresses in the container, connected from inside** | B, plus the `fetch` and late start | The same as B |
| D. The same through a port or tunnel | Similar to C | Whatever the Mac can reach over the network |
| E. These servers on the Mac | Nothing | The Mac's files, through the browser. And they don't see the clone |

## Recommendation for v1

1. **Build B and C,** next to the network servers of the MCP report. The parts are small, but the general form of C was tested only in the audit. If v1 must shrink, start with A.
2. **Give them a setting of their own,** such as `containerMcpServers`, in the shape of `mcp.json`. Nothing in it is trusted with the Mac.
3. **Don't read `.mcp.json` in v1.** Entries written for a Mac often need other flags, as Chrome's does. If a repository may say what its agents need, that needs a form of its own (inferred).
4. **Put the Chrome entry, the Containerfile lines and a 1 GB limit in the docs** as the frontend example.

## Not determined

A real model, a large Storybook, `test-run`, x64, two containers at once, servers that need a login, and servers that only speak MCP 2026-07-28. The bridge passes on everything inside an answer, including changed tool lists, but not messages that a server sends separately.
