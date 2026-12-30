# Moving an extension's tool into the agent's container

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) It follows from [What runs inside an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/12): pi runs on the Mac, and only its seven file and shell tools and `!` run in the container. Terms follow `GLOSSARY.md`. Which tools are safe on the Mac is in [the audit](tools-extension-audit.md).

Checked on 2026-12-30 with pi 1.12.0, podman 6.2.1 and Node 26 in a Debian container on an arm64 Mac.

**How claims are marked**
- **Tested**: seen in a real run, with a real pi on the Mac in RPC mode, pi's fake model, and the packages installed only in the container. **Read**: from source or docs. **Inferred**: my conclusion.
- `pi:` is a path inside [`@earendil-works/pi-coding-agent@1.12.0`](https://github.com/earendil-works/pi/tree/v1.12.0/packages/coding-agent), `core:` one inside `@earendil-works/pi-agent-core@1.12.0`, `wa:` one inside [`pi-web-access@0.49.0`](https://github.com/nicobailon/pi-web-access/tree/v0.49.0).

## The answer

1. **Yes, in general.** A small host in the container ran five published packages without changing them (tested). It uses pi's own extension loader, so there is no imitation of pi to maintain.
2. **But not everything comes along.** Custom UI, renderers, most events, commands and model access don't work without more parts.
3. **It isn't cheap to run.** Each pi needs its own host: about 125 MB of the VM's memory, plus Node and 167 MB of pi's packages in the image (tested).
4. **For v1, don't build it.** Tools that only run a command are better as a CLI in the image. Tools that need the user, the pi session or the model belong on the Mac anyway. That leaves few tools that need moving, mostly web fetching, and `curl` covers ordinary pages.
5. **`pi-web-access` can be moved without a host.** It brings its own MCP server. Pi's own MCP support ran it through `podman exec` in one line (tested).

## How an extension's tool runs in pi

- **On the Mac, inside the pi process.** Pi calls the tool's `execute(id, params, signal, onUpdate, ctx)` directly (`pi:dist/core/tools/tool-definition-wrapper.js`).
- `signal` cancels the call. `onUpdate` streams partial results.
- **`ctx` holds live objects:** the UI, the pi session, the model registry with its logins, the folder, and `executeTool` for calling other tools (`pi:dist/core/extensions/runner.js:628-738`). `pi.exec` starts a program on the Mac (`pi:dist/core/exec.js:15-20`).
- **Only pi's own tools have pluggable operations:** `read`, `write`, `edit`, `bash`, `powershell`, `ls` and `find`. `grep` has them too, but always runs the Mac's `rg` (`pi:docs/extensions.md:2422-2454`). `bash` also has a hook that can change the command.
- **Extension tools have nothing like it.** The tool definition has no such field (`pi:dist/core/extensions/types.d.ts:491`). An author would have to add it, and none of the five packages I tried does (read).
- **The `gondolin` and `ssh` examples move pi's own tools only.** Pi's docs say other extension tools still run on the host (`pi:docs/containerization.md:183`).
- Four published sandbox extensions do the same: `@e2b/pi` 0.1.1, `@daytona/pi` 2.0.1, `pi-container-sandbox` 0.2.2 and `external-sandbox-pi` 0.1.0. The last one blocks every other tool, like our prototype (read).

**Can our extension replace, wrap or redirect one?**

| Way | Result |
| --- | --- |
| Register a tool with the same name while loading | Pi refuses to start (tested) |
| **Register it in `session_start`, with our extension loaded first** | **Ours runs, without an error** (tested) |
| The same, but loaded second | Theirs runs, on the Mac (tested) |
| `tool_call` event | Can change the input or block. A blocked call is always an error, so it can't carry a result from elsewhere (tested; `core:dist/agent-loop.js:513`) |
| `tool_result` event | Can replace the result, but the tool has already run on the Mac (`pi:docs/extensions.md:1042`) |
| Get the other tool's `execute` and wrap it | Not offered. `getAllTools()` leaves it out (`pi:dist/core/agent-session.js:1220`) |

An agent's pi doesn't need any of this if it never loads the moved package on the Mac.

## The general approach: a tool host

I built a throwaway version of about 160 lines, half in the container and half on the Mac.
- **In the container:** a Node program loads the package with `discoverAndLoadExtensions` and `ExtensionRunner`, which pi exports (`pi:dist/index.js:10`). It sends the list of tools, then runs calls. Messages are lines of JSON through one `podman exec -i` that stays open.
- **On the Mac:** our extension registers a matching tool for each one, and forwards its calls.
- **An imitation without pi's packages won't do.** `pi-web-access` fails to load without `pi-tui` (tested), and others import helpers from pi itself.

**Five packages, unmodified (all tested)**

| Package | Worked | Didn't |
| --- | --- | --- |
| `pi-web-access` 0.49.0 | Search without a key, reading a page, cloning a GitHub repository. The clone lands in the container, where the agent can read it | Answers about a page and OpenAI search, which need pi's model login. `summary-review` tried to open a browser, waited 21 seconds and went on without it |
| `pi-ast-grep` 0.1.0 | Everything I tried | It has [no build for Alpine](https://www.npmjs.com/package/@ast-grep/cli/v/0.43.0?activeTab=code) on arm64, only for Debian-like systems (read) |
| `@nicknisi/pi-ast-grep` 0.3.17 | Search and rewrite | Failed until I added `ast-grep` to the `PATH` |
| `@juicesharp/rpiv-todo` 2.16.0 | Adding and listing tasks | Its on-screen list. After a restart its tasks were gone, until I copied the pi session's entries in |
| `@juicesharp/rpiv-ask-user-question` 2.16.0 | The question appeared on the Mac and the answer went back, because it supports pi's RPC mode | Its own dialog |

**What breaks, and what it would take**

| Part | Result |
| --- | --- |
| Streaming, cancelling, errors, images | Work (tested) |
| Pi killed with `kill -9` | The host and a command it had started were gone within half a second (tested) |
| Host killed | The running call and later ones fail with a clear message. Nothing runs on the Mac (tested) |
| Speed | 1 to 3 ms per call for small results. Start takes 0.3 s, or 1 s the first time a large package loads (tested) |
| `select`, `confirm`, `input`, notices | Work when forwarded, as pi's RPC mode does (tested) |
| `ctx.ui.custom`, widgets drawn by code, renderers | Lost, they are functions (tested). Pi then shows the plain text (`pi:docs/extensions.md:2676`) |
| Events | Only `session_start`, which the host sends itself (tested). Each other event needs forwarding, and some need an answer back |
| Commands, shortcuts, flags | Lost. `pi-web-access` has four commands (tested) |
| Argument clean-up (`prepareArguments`) | Must run on the Mac, before pi checks the input (`core:dist/agent-loop.js:497`). The host is too late |
| `setActiveTools` | Not connected. It sets pi's whole list, so forwarding it as it is would switch off all other tools (*inferred*) |
| Calling other tools | Not connected. It could go through pi on the Mac, where our checks apply (*inferred*) |
| Pi session | Empty, unless its entries are copied in. They hold the whole conversation |
| Shared memory | Tools of one package share it, as they should. A subagent has its own pi, so its own host |
| Model | No model is available (tested). Forwarding model calls isn't enough, because packages ask for the key itself (`wa:page-query.ts:119`, `wa:openai-search.ts:306`) |
| Mac-only programs | Need a Linux build. Install packages in the image, never copy the Mac's `node_modules` |

**The host's replies are a new way out.** An agent that is root in its container can change the host or write its messages. So the Mac side must accept only a fixed list of them. My throwaway called any `pi` method by name, and `pi.exec` would then have run commands on the Mac (read). Even with a fixed list, code in the container could show the user a false question.

## Case by case

- **A CLI in the image, used through `bash`.** Best for tools that only run a program: `ast-grep`, linters, `curl`. Nothing to forward, and only the image changes. The model loses the tool's description, so it may need a line in the prompt.
- **An MCP server from the same package.** `wa:README.md:341` documents one, which needs Node 22.19 and no pi. `pi.registerMcpServer` with `podman exec -i … mcp-cli.js` ran search and a GitHub clone inside. It used 88 MB and ended with pi (tested). With `--no-mcp` or `--no-extensions`, which the other reports recommend, a registered server doesn't start unless our extension brings pi's MCP support itself (tested). It leaves out the parts that need pi's model or UI. The MCP report covers the general case.
- **Our own version of one tool.** Like the prototype's `grep`: we write and maintain it.
- **Pluggable operations or a command prefix.** Only if the author offers them. None of the five does.

## What a moved tool needs inside

| Needs | Exposes to code in the container |
| --- | --- |
| **Node** and the package's dependencies: 73 MB for `pi-web-access`, 51 MB for each copy of `ast-grep` (tested) | The package's code and install scripts, which then run in the container and not on the Mac |
| **Pi's packages**, for the host only: 167 MB (tested) | Nothing secret. No login is needed |
| **Programs it calls:** `git`, `gh`, `ffmpeg`, `ast-grep` | Whatever login they get. See [the CLI report](tools-cli.md) |
| **Its settings file**, such as `web-search.json` in pi's folder | Any key written in it |
| **API keys** | **Every command of the same user, or root, can read them.** I read a dummy key from the host's environment as root. As another user it was refused (both tested). But an agent that uses `apt-get` has to be root |
| **Network** | Nothing new, `bash` already has it. With the `blackhole` network from the [podman notes](https://github.com/TxHawks/pi-rex-subagents/blob/research/sandboxed-subagents/docs/research/sandbox-podman.md), a tool can't reach the Mac's `localhost` |

- Keys that come from a command, such as a password manager, don't work inside (*inferred* from `wa:credential-source.ts`).
- A proxy on the Mac could add the key, so it never enters the container. Docker's sandboxes do that (`pi:docs/containerization.md:84`). That is one more part to build.

## Options

| Option | Cost: to build and keep working | Exposes |
| --- | --- | --- |
| **A. Don't move extension tools** | Nothing | Nothing. Agents miss tools that aren't safe on the Mac |
| **B. CLI in the image** | One more package in the image, for each tool | Only a key, if the CLI needs one |
| **C. The package's own MCP server, inside** | Our own MCP support (option C in [the MCP report](tools-mcp.md)), one entry for each server, Node and the package in the image, and allowing its tools in our list | Its keys. About 90 MB for each pi |
| **D. General tool host** | The host, the forwarding, a fixed list of messages, and installing each package a second time in the image. Retest with each pi release and each package. More parts for events, sessions and models | Its keys, the conversation if copied in, and a new channel to the Mac. About 125 MB or more for each pi |
| **E. Our own version of a tool** | Write and maintain each one | Only a key, if it needs one |

## Recommendation for v1

**A and B.** Leave the tool host out.
- **The need is small.** Of the five packages, two are replaced by a CLI, and two need the user or the pi session, so they fit on the Mac. Web search with a key is also better there, because the key then stays out of the container.
- **Memory decides it.** The VM has about 900 MB free. An agent with three subagents would use 500 MB for hosts alone.
- **If page fetching with `curl` turns out too weak,** try C with `pi-web-access` before D. It needs no key for fetching. If the MCP report's mechanism is built, C needs no more code, only an entry and the package in the image.

**For the trusted-tools setting:** it only has to say what runs on the Mac: which packages load there, and which of their tools an agent may use ([the audit](tools-extension-audit.md)). Moving a tool doesn't need a value there in v1. If D is ever built, a moved package must not be loaded on the Mac as well.

**For the image:** nothing from this report. C would need Node 22.19 or later, D also pi's packages. For both, use a Debian-like base, not Alpine, which some packages have no build for.

**Against earlier decisions:** D would put pi's npm packages in the container, which was settled to have no pi. No pi would run there and no login is needed, but the image would have to follow pi's version.

## Not determined

- Anything with a real model, a real key, or a peeked pane. RPC mode has no renderers, so I didn't see how a forwarded result looks.
- Whether one host could serve an agent and its subagents.
- How often a pi release would break the host. It uses exported functions, but pi's docs don't describe this use.
- Packages that replace pi's own tools, start servers, or act on events.
- Why one simple page and DuckDuckGo search failed in `pi-web-access`. Its messages blamed the page and a bot check.
