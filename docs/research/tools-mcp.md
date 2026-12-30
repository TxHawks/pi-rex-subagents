# MCP servers for an agent whose tools run in a container

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) It follows from [What runs inside an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/12): pi runs on the Mac, and only its seven file and shell tools and `!` run in the container. Terms follow `GLOSSARY.md`. Two worked examples came later: [Figma](tools-mcp-figma.md), and [Chrome DevTools and Storybook](tools-mcp-frontend.md) ("the frontend report"). This report was corrected where they proved it wrong.

Checked on 2026-12-30 with pi 1.12.0, podman 6.2.1, `pi-claude-bridge` 0.13.4 (Claude Agent SDK 0.3.321), `@modelcontextprotocol/server-filesystem` 2.6.0, `server-everything` 2.5.1 and `mcp-remote` 0.21.1.

**How claims are marked**
- **Tested**: seen with a real pi and its fake model. The published servers ran only in the container. **Read**: from source or docs. **Inferred**: my conclusion.
- **Audit**: tested in a later check of the frontend report.
- `pi:` is a path inside [`@earendil-works/pi-coding-agent@1.12.0`](https://github.com/earendil-works/pi/tree/v1.12.0/packages/coding-agent), `mcp:` one inside `@earendil-works/pi-mcp@1.12.0`, `pcb:` one inside [`pi-claude-bridge@0.13.4`](https://github.com/elidickinson/pi-claude-bridge).

## The answer

1. **Yes, and both kinds work.** A server that pi starts as a program (stdio) runs in the container through `podman exec -i`. A server with a URL is called by pi, from the Mac (both tested).
2. **Refusing a server's tools isn't enough.** Pi starts every server in the user's `mcp.json` with each pi, on the Mac, also when its tools are blocked. `--no-mcp` stops that (tested).
3. **Our extension can take over pi's MCP support** with one exported function, and then decides which servers exist (tested).
4. **A server in the container reaches only what `bash` there reaches,** and the agent can read any key it gets. So it needs no trust, only a way to connect. A network server adds an account, without its login entering the container.
5. **For v1:** any server in the container, through [one mechanism](#one-mechanism-for-any-server-in-the-container), and network servers that the user lists, called from the Mac.
6. **`pi-claude-bridge` keeps other MCP servers out, but only by default.** With `strictMcpConfig: false`, Claude Code runs them on the Mac and our extension never sees the call (tested).

## How pi supports MCP

- **Built in.** Servers come from `~/.pi/agent/mcp.json`, and from `.pi/mcp.json` in pi's folder if the project is trusted (`pi:dist/extensions/mcp/config.js:104-107`). Pi doesn't read `.mcp.json`.
- **Each pi starts its own servers** when its session starts, and keeps them until it ends (`pi:dist/extensions/mcp/index.js:1035-1062`).
- **A server on the Mac gets pi's whole environment,** including API keys (tested; `mcp:dist/transports/stdio.js:95`).
- **Entries can appear without `pi mcp add`.** Logging in to Radius adds a server to the user's file (`pi:docs/cli.md:309`).
- **Names:** `mcp__<server>__<tool>`, where other characters become `_`. If any server has resources there are also `list_mcp_resources`, `list_mcp_resource_templates` and `read_mcp_resource`, which reach all of them (`pi:docs/mcp.md:80`, `:265-273`).
- **By default the model doesn't see the tools.** It calls them from `codemode` scripts. Each such call still passes `tool_call` under its own name (tested).
- **In `getAllTools()`,** a tool's `sourceInfo.path` is `builtin:mcp`, and its `source` only `builtin`, as for pi's own tools. If we took over, both are our extension's (tested). Hints such as `readOnlyHint` come from the server and aren't verified (`pi:docs/extensions.md:2803`).

**What an extension or a flag can do (all tested)**

| Way | Server starts on the Mac? | Tools usable? |
| --- | --- | --- |
| Block in `tool_call` | Yes | No |
| `--tools read,bash`, or `--exclude-tools 'mcp__*'` | **Yes** | No |
| `--tools read,codemode` | Yes | **Yes, all of them** |
| `pi.registerMcpServer` with the same name | Yes, the user's file wins | The user's |
| `--no-mcp`, or `-ne` | No | None |
| **`--no-mcp -e ours`, where ours calls `createMcpExtension({ loadConfig })`** | **Only what `loadConfig` returns** | **Only those** |

- `createMcpExtension` is exported and documented for the SDK (`pi:docs/sdk.md:116`). Using it inside an extension isn't described, so check it with each pi release.
- **It also starts servers that other extensions register.** Hiding `getMcpServers` from it stopped that (tested).
- Pi's own reader of `mcp.json` isn't exported, so our extension has to read and check that file itself (read; `pi:dist/index.js:36`).
- With `--no-mcp`, nothing starts if our extension is missing (tested). The flag doesn't affect ours. It also doesn't stop a third-party MCP extension (`pi:docs/cli.md:203`).

**Third-party adapters** still have a use. [`pi-mcp-adapter`](https://github.com/nicobailon/pi-mcp-adapter) 7.0.1 starts servers only when needed, keeps logins in the Keychain and supports prompts and forms. It replaces the built-in support and reads `.mcp.json` too. Agents don't need it. It can also reach every server through one tool called `mcp`, so trusting that name trusts them all (read: its README and changelog).

## Stdio servers in the container

The entry becomes `podman exec -i -w /workspace -e NAME <container> <command>`. Results, all tested:

- **Files are the container's.** `server-filesystem` read and wrote files that `bash` there saw. A Mac path was refused, and so was a link in the clone that points to one.
- **Pi announces its Mac folder as the workspace.** This server ignored it, because the folder doesn't exist inside (its `dist/server.js:243`). Chrome's refused to write in the clone until a flag named the folder (frontend report).
- **Long results are saved on the Mac.** Over 20 KB, pi gives the model a Mac path, and `read` in the container can't find it. The prototype's fix for `bash` works here too (frontend report). Network servers need it as well.
- **Environment:** only the variables named with `-e` get in. Passed by name, the value isn't in the Mac's process list.
- **The agent can read every key a server gets,** from `/proc/<pid>/environ`. Running the server as another user blocked a direct read, but root got it with `su`.
- **Container stopped:** the call fails with a clear message and nothing runs on the Mac. After a restart, the next call reconnects.

**Does the server end with pi?**

| | Well-behaved server | Server that ignores closed input | The same, with a wrapper |
| --- | --- | --- | --- |
| `/quit`, pane closed, `kill -9` of pi or of podman | Gone | **Keeps running, in all four cases** | Gone, in all four cases |

The wrapper is seven lines of shell, like the prototype's for `bash`. The MCP spec asks the client to [close the input first](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle), but a server doesn't have to obey.

**What it costs to run**
- **Each pi has its own copy.** An agent with one subagent ran two. The second ended with the subagent.
- **Memory:** about 33 MB in the VM per copy for a small server, up to 520 MB for one with a browser (frontend report), and 31 MB for podman on the Mac. Three small servers for an agent with three subagents need about 400 MB of the VM's 900 MB (*inferred*).
- **Start:** 0.2 s until its tools are listed. With `npx -y`, 2.6 s the first time in a container, then 0.4 s. For my own small server it was 94 ms inside against 35 ms on the Mac.

**The image** needs each server's runtime and package. `server-filesystem` asks for Node 24 or later, though it ran on 22.24. Entries that use Mac paths, `docker` or Mac apps won't work inside (*inferred*).

## One mechanism for any server in the container

`createMcpExtension` accepts a `createTransport`. So our extension makes the connection for each entry, and pi's own client does the rest.

- **Stdio:** `podman exec -i` with the wrapper above. The entry's command and variables go in as one quoted argument for `bash` (frontend report).
- **Streamable HTTP:** pi's `StreamableHttpTransport` with our own `fetch`, about ten lines. It runs one `podman exec` per request and connects from inside. This worked with every server the audit tried, also where a small bridge of bash and `curl` failed. Storybook was only tried with the bridge. Pi doesn't offer that class to extensions, so ours must bring `@earendil-works/pi-mcp` in pi's version.
- **Not covered:** the old SSE transport, which pi doesn't support, servers that need a login, and servers that only speak MCP 2026-07-28.

**It must refuse:**
- any address except the container's own `localhost`, also after a redirect, and any login. The `fetch` must never connect on the Mac. A first version did, so this needs a test of its own (audit).
- expanding `!command`, `${NAME}` or `~/` on the Mac.
- server names that contain `__`, or are the same once `-` becomes `_` (read), and tool names with anything but letters, digits, `_`, `-`, `.` and `/`. Others can carry control codes for the terminal (audit).
- file paths from the text of a result. Only the file in `details.fullOutputPath` may be copied in.

**What stays open:**
- **A server can change its tools and their descriptions at any time,** and pi passes that on to the model (audit). In the container this adds no reach, but the text can steer the model. For network servers, a list of single tools refuses new ones, but not a changed description (*inferred*).
- **The map says the set of tools never changes during a pi session.** With `direct`, a server that starts late or changes its tools breaks that. With `codemode`, pi appends the news to the conversation, so earlier messages stay cached (read; `pi:docs/mcp.md:103`, `:231`). `codemode` itself must then be on from the start, because pi otherwise turns it on when the first server connects (`:233`).
- **A server with an address may not be running yet.** Pi tries once and gives up. Our extension has to register it once the port is open (frontend report).
- **It can write to pi's log and temporary folder on the Mac,** and learn the path of pi's folder (audit).

## Network servers

- **The call comes from the Mac.** So it has the Mac's place in the network: VPN, office network and `localhost`. A server on the Mac's `localhost` answered pi, but not the container, whose network had the `blackhole` route (tested).
- **The agent chooses the tool and its input, not the address,** as long as it doesn't control the server. The address and headers come from the user's file. But pi follows redirects, so a server in the container could send it to a service on the Mac (frontend report).
- **`localhost` servers often control a Mac app,** such as a browser or an editor. Listing one trusts that app (*inferred*).
- **From inside instead:** [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) turns a URL into a stdio server. It worked for a server in the same container (tested). A login would then be stored inside, in `~/.mcp-auth`, where the agent can read it (read: its README).

**Logins**
- Pi keeps OAuth tokens in `~/.pi/agent/mcp-auth.json`, readable only by the user, one for each server name and URL (tested; `pi:dist/extensions/mcp/oauth.js:40-50`). `read` and `bash` in the container couldn't reach it (tested).
- **A login from the user's normal pi is reused,** if the name, URL and pi folder are the same. A pi that was already running picked it up at its next prompt (tested).
- **`/mcp login` works in a hidden pane,** and pi never opens the browser by itself (tested with a fake login server). But the notice "needs sign-in" shows only in that pane, and the model just gets "Tool not found". Our extension would have to pass this on.
- **The agent can do whatever the server's tools allow with that account,** including writing. A hostile web page or issue could steer it. The limits are the login's scope and the tools the user lists.

## Servers from the clone

- **Nothing starts them today.** Pi runs in an empty folder, so it never sees the clone's `.pi/mcp.json`. The prototype showed that a pi that trusts a Mac copy of the clone does run them on the Mac.
- **They could run in the container,** by reading the file as text. The agent could start the same program with `bash`, so this exposes nothing new. But rewriting `command` alone is not safe:
  - A value such as `"!command"` in `env` **runs on the Mac**, and `${NAME}` copies a variable from the Mac (both tested). Writing `$$` and `$!` prevents it (tested).
  - `env` also applies to the podman client on the Mac (`mcp:dist/transports/stdio.js:95`). Use `-e NAME=value` for these instead.
  - Entries with a URL must be refused, because pi would call an address chosen by the repository, from the Mac. The exception is `localhost`, connected from inside the container.

## `pi-claude-bridge`

Tested with the real bridge and Claude Code, a separate home folder and a fake API. I gave Claude Code servers and hooks from every place.

| Setting under `provider` in `claude-bridge.json` | Other MCP servers | Hooks of the user and of plugins | Claude Code's own tools |
| --- | --- | --- | --- |
| Defaults | None | **Run on the Mac** | Off. A call to `Bash` was refused |
| `strictMcpConfig: false` | **User's and plugins' start on the Mac.** A call ran there, without pi's `tool_call` | Run | Off |
| `disableAllHooks: true` | None | None | Off |
| `userSettings: false` | None | None, and no plugins | Off |

- The clone's `.mcp.json` and `.claude/settings.json` were never used, in any of these.
- The bridge passes `tools: []`, `strictMcpConfig` and only the user's settings (`pcb:src/index.ts:2121-2155`). Servers connected in the claude.ai account are always off (`pcb:src/cc-child.ts:40`).
- **Hooks are the user's own scripts, but they receive the agent's input.** One that acts on every tool call would do so on the Mac, with paths and text the agent chose.
- These settings are in the user's file and apply to every pi. Our extension can read the file and refuse to start an agent if `provider.strictMcpConfig` is `false`. At the top level of the file the setting does nothing (tested).

## Options

| Option | Cost: to build and keep working | Exposes |
| --- | --- | --- |
| **A. No MCP** | `--no-mcp` for each agent and subagent | Nothing |
| **B. Listed network servers, from the Mac** | A, plus `createMcpExtension` with our own reader and filter for the user's file, allowing those tools, and passing on "needs sign-in" | The account behind each server, and the Mac's network for that one address |
| **C. Any server in the container** | B's parts, plus the mechanism above, and a runtime and package in the image for each server | Only the container, and every key given to a server. 33 to 520 MB for each server and pi |
| **D. Listed stdio servers, on the Mac** | Nothing beyond B | Everything the server can do as the user, with pi's API keys in its environment |
| **E. Network servers with a login, from inside** | C, plus `mcp-remote` and a way to log in there | The login itself, to every command in the container |
| **F. Servers the clone asks for, in the container** | C, plus reading and escaping the file, and asking the user | Only the container, if every value is escaped, and any key the user gives them |

## Recommendation for v1

**B and C, and refuse the rest with a clear message.**
- B gives an agent an account that `bash` doesn't have, and needs nothing in the image.
- C lets each project bring its own servers, without a change to our extension. Where a server also exists as a command, `bash` is simpler.
- D would let a file server put the Mac's files back within reach. So it is refused, unless the user lists its tools one by one, as for any other trusted tool.
- Our extension should name no servers. What a project and a role can set is open, in [the settings ticket](https://github.com/TxHawks/pi-rex-subagents/issues/16).

**In the settings:** a server in the container needs only an entry with its `command` or `url`. Network servers, and those on the Mac, use the trusted-tools setting from [the audit](tools-extension-audit.md). MCP tools come from no package, so the server is the key: `"mcp:linear": { "get_issue": {} }`, or `{ "*": {} }` for the whole server. Our check compares that with pi's name, `mcp__linear__get_issue`. Refusing a parameter works as for other tools (tested).
- **An entry must also decide whether the server starts.** Connect only servers that an entry names, and check each call in `tool_call`.
- Refuse the three resource tools unless every connected server is listed whole, because they reach all of them (tested).
- A role with `tools` needs `codemode` in it, or the agent can't reach MCP tools that aren't declared directly.
- **The audit's `--no-extensions` turns `codemode` off too.** Then start pi with `-e builtin:codemode`, or have our `loadConfig` set `exposure: "direct"` for each server (both tested). `codemode` runs its scripts on the Mac, in a sandbox without files or network, but they can also run decision and image models with the user's login (read; `pi:docs/codemode.md:7`, `:75`).

**Do these in any case:** start every agent and subagent with `--no-mcp`, and check `provider.strictMcpConfig`. The audit's `--no-extensions` turns pi's MCP support off too.

**The image:** nothing for B. For C, each server's runtime and package, which differ per project.

**Against earlier decisions:** nothing contradicts them. Three need an addition: refusing other tools doesn't stop their servers from starting, the bridge has a setting that goes around our extension, and "the set of tools never changes" only holds with `codemode`, as described above.

## Not determined

- A real model, a real account, and login servers that behave unusually.
- Claude Code with a real login. [Its docs](https://code.claude.com/docs/en/cli-reference) say a built-in `claude-artifacts` server can load even in strict mode. It didn't in my test. Servers and hooks set by an organization weren't tested either.
- Whether our extension and a third-party adapter can be loaded together.
- A podman that hangs instead of failing.
