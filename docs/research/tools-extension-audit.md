# Which extension tools can be trusted on the Mac

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) It follows from [What runs inside an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/12): only the seven file and shell tools run in the container, and other extensions' tools are refused unless a setting trusts them. Terms follow `GLOSSARY.md`. [Moving extension tools into the container](tools-extension-mechanism.md) and [MCP servers](tools-mcp.md) are separate reports.

Checked on 2026-12-30 with pi 1.12.0 and Node 26 on the Mac, and Node 24 in the test container.

**How claims are marked**
- **Tested**: seen in a real run. Pi tests used the prototype's fake model and small packages I wrote. The real `pi-web-access`, `pi-tool-display` and `pi-claude-bridge` ran only in a container.
- **Read**: from source or docs. **Inferred**: my conclusion.
- `pi:` is a path inside `@earendil-works/pi-coding-agent@1.12.0`, `wa:` a path inside [`pi-web-access@0.49.0`](https://www.npmjs.com/package/pi-web-access/v/0.49.0). Other packages are named with their version in the table.

## The answer

1. **Few common tools are safe as they are: a todo list, a question to the user, and reading stored search results.** Web search is safe once four of its parameters are refused, unless the user's `web-search.json` turns on one of the options below.
2. **`fetch_content` isn't safe on the Mac.** It reads local PDFs and videos, uses the user's GitHub login, and can be made to reach services on the Mac's `localhost`. The container has `curl` for ordinary pages.
3. **Never trust a tool that runs commands or starts agents.** An agent it starts has pi's own tools, on the Mac, and our extension never sees those calls (tested).
4. **Identify a tool by package and name.** A name alone can be taken by another package (tested).
5. **Refusing tools isn't enough. The setting should also decide which packages an agent's pi loads.** A package without tools still runs its code on the Mac. And one that replaces `bash`, such as `pi-tool-display`, stops the agent's pi from starting (both tested).

## `pi-web-access`

It has four tools, plus `web_enable`, which only turns the others on.

| Tool | On the Mac it can |
| --- | --- |
| `web_search` | Call search services with the user's API keys. `workflow: "summary-review"` starts a local server and opens the browser (`wa:index.ts:1489-1607`). The user's own settings can also turn that on for every search. `includeContent` fetches the result pages, with everything `fetch_content` does below |
| `source_check` | The same search. `fetchContent` fetches the top five pages (`wa:web-tool-core.ts:1085-1088`) |
| `fetch_content` | Everything in the next table |
| `get_search_content` | Only read results stored earlier. A path as `responseId` found nothing (tested) |

| Checked in `fetch_content` | Result |
| --- | --- |
| Local paths and `file://` | **Reads any PDF on the Mac** (tested; `wa:extract.ts:826-827`, `566-589`). For other files the error says whether they exist (tested; `:576`, `:579`) |
| Local videos | **Extracts frames with `ffmpeg`** (tested; `wa:video-extract.ts:221`). Without a time, it uploads the whole file to Google if a Gemini key or cookie access is set up (read; `:317-349`) |
| GitHub addresses | **Uses the user's `gh` login**, so private repositories too. It ran `gh repo clone` and `gh api` (tested with a fake `gh`; `wa:github-extract.ts:608`, `wa:github-api.ts:90-118`). Without `gh` it runs `git clone` (`wa:github-extract.ts:616`) |
| Where clones go | `pi-github-repos` in the Mac's temporary folder (`wa:github-extract.ts:117`). The result tells the model to use `read` and `bash` there, which can't work from the container |
| Other programs | `yt-dlp` and `ffmpeg` for YouTube frames (tested; `wa:youtube-extract.ts:170`, `:188`), `ffprobe`, and `curl` when a proxy is set |
| Browser cookies | Off by default (`wa:chrome-cookies.ts:124`). Once on, it copies the browser's cookie database and gets its key from the Keychain (`:188`, `:537`). `auth` then sends cookies to hosts the user listed, over HTTPS only (`wa:auth-fetch.ts:43-57`) |
| `localhost` and private addresses | Blocked, also as IPv6 or behind a host name (tested; `wa:ssrf-protection.ts:236-281`) |
| Redirects to them | Blocked (tested; `:309`) |
| **`proxy` parameter** | **Gets around the block.** With `proxy: "http://127.0.0.1:3000"` and a public address, a service on `localhost` got the request, and its answer came back (tested; `wa:utils.ts:346-358`, `:439`) |
| **DNS that changes its answer** | **Gets around the block.** The name is checked, then looked up again to connect (tested; `wa:ssrf-protection.ts:290-295`). It needs a domain the attacker controls |

- `web_search` and `source_check` have the same `proxy` parameter. Both connected to the local port (tested). Search services use HTTPS, so a local service's answer shouldn't come back that way (*inferred*).
- **Refusing parameters doesn't cover `web-search.json`,** which every pi of the user reads. With all three refused, `workflow: "summary-review"` there still opened the browser, a key written as `"!command"` ran that command, `proxy` started `curl`, and `allowBrowserCookies: true` copied the browser's cookies when the model chose `provider: "gemini"` (all tested). The model can't change these settings, or the address of a search service (read).
- **`provider: "gemini"` can also ask the user for their browser cookies,** in the hidden pane, if no Gemini key is set up (tested). Refusing `provider` too prevents that, unless the user's settings choose Gemini. So the example below refuses it.
- **What can be sent out:** whatever is in a query, address or `prompt`. An agent with network access can do that from its container anyway. New on the Mac is what the tool can fetch first: a local PDF or a private repository.
- `mode: "answer"` also sends the page to a model, with the user's model login (read).
- `lockProxy` in its settings refuses `proxy`, but only works if a proxy is configured (`wa:utils.ts:338`, `:355`). Its GitHub, YouTube, video and PDF parts can be turned off too. That would also change the user's own assistant.

## Other common packages

Chosen from pi's [package gallery](https://pi.dev/packages) and npm's monthly downloads (in brackets). All **read**, not run, except `pi-tool-display`. `pi-mcp-adapter`, the most downloaded, belongs to the MCP report.

| Package | What its tools reach on the Mac | Trust |
| --- | --- | --- |
| `pi-subagents` 0.91.0 (860,000) | Starts agents inside its own process, with pi's own tools (`src/runs/shared/child-session.js:476-497`). `acceptance` can run shell commands (`src/runs/shared/acceptance.js:1408`) | Never |
| `context-mode` 2.2.25 (376,000) | `ctx_execute` "runs code on the host as the user", in its own words (`pi/index.js:24723`). Its event handlers steer the model from `bash` to it | Never |
| `pi-claude-bridge` 0.13.4 (341,000) | Has no tools. See below | Must be loaded, if it is the model provider |
| `pi-intercom` 0.19.0 (282,000) | Sends messages to the user's other pi sessions, which can start a turn there (`index.ts:2690`, `:1395-1417`). Those have no container | Never |
| `@juicesharp/rpiv-ask-user-question` 2.16.0 (212,000) | Only shows a question. It starts an editor when the user asks for one (`state/external-editor.ts:19`) | Yes. But it waits in a hidden pane |
| `pi-background-tasks` 2.8.1 (202,000) | `bg_run` runs any shell command (`dist/src/extension.js:696`). Others start agents | Never |
| `pi-schedule-prompt` 0.5.1 (152,000) | Sends a prompt later to the same pi, which is fine. With `model`, it starts a pi session with all seven of pi's own tools (`src/subagent.ts:23`, `:210-255`) | Only if `model` is refused |
| `@juicesharp/rpiv-todo` 2.16.0 (143,000) | Only its own list, saved in the pi session (`todo.ts:72`) | Yes |
| `pi-tool-display` 0.5.0 (2,500) | Replaces all seven tools, and runs pi's own on the Mac (`src/tool-overrides.ts:1641`). Alone, its `bash` ran in the local shell (tested) | Never. It can't load beside ours |

**`pi-claude-bridge`.** It starts Claude Code on the Mac with `tools: []`, so by default Claude Code runs nothing for the model (`src/index.ts:2123`). `provider.strictMcpConfig: false` changes that, see [the MCP report](tools-mcp.md). It still:
- uses the user's Claude login and runs the hooks and plugins in `~/.claude/settings.json`. `provider.userSettings: false` turns the last two off (`src/config.ts:61`).
- keeps its own copy of the conversation in Claude Code's session files.
- replaces `@path` in a prompt with that Mac file. The prototype has a fix.

It has no `AskClaude` tool. That one comes from a separate package, `pi-claude-bridge-askclaude` 0.1.2. **Never trust that package.** Mode `full` gives Claude Code its own `Bash` without asking, and the default mode still reads files on the Mac (`src/index.ts:26-41`, `:146`).

## A test for tools that aren't listed

Assume the worst input a model could write. Refuse the tool if any answer is yes:
1. Can it open a file or folder that the input names?
2. Can it run a program or code?
3. Can it start an agent, or send a message to another pi session?
4. Can the input choose the address it connects to, also through a proxy?
5. Does it use a login that can do more than the agent should?

**Where to look:** parameters such as `path`, `file`, `url`, `command`, `cwd`, `proxy`, `prompt` and `task`. In the source: `child_process`, `pi.exec`, `node:fs`, `fetch` and `createAgentSession`. If only one parameter is the problem, refuse that parameter. A tool's own `readOnlyHint` proves nothing, because pi doesn't check it (`pi:docs/extensions.md:2803`).

## What pi offers for the setting

| Question | Answer |
| --- | --- |
| Which package did a tool come from? | `getAllTools()` gives each tool's `sourceInfo`. `source` is the text from the user's `packages`, such as `npm:pi-web-access` (tested). The `tool_call` event only has the name, so look it up there (tested) |
| Is `source` always usable? | With a version it is `npm:name@1.0.0`. A loose file in the extensions folder is just `auto`. A folder given with `-e` is `cli`, unless the package is also in the user's settings (all tested) |
| Trust per tool, per package, or both? | All three work. The pair is one comparison (tested) |
| Check or block a parameter first? | Yes. `tool_call` sees the final input and can block. Refusing `proxy` worked with the real `web_search` (tested) |
| Can something change the input after our check? | Yes, a handler of an extension loaded later (tested). `Object.freeze(event.input)` made that call fail instead (tested) |
| Does it cover calls from another tool? | Yes. A trusted tool that called `bash` got the container's, and `read` was refused (tested) |
| Does it cover an agent the tool starts itself? | **No.** Its `bash` ran on the Mac, and our handler saw nothing (tested) |

**Two extensions with the same tool name**
- **Both register while loading:** pi refuses to start (tested, also with the real `pi-tool-display`).
- **One registers later, or the clash first appears at `/reload`:** no error. The extension loaded first wins (tested). `-e` extensions load before those in settings (`pi:dist/core/resource-loader.js:528`), so ours keeps `bash` if it is the first `-e`. When another came before it, that one's `bash` won.
- **We can detect it.** `sourceInfo` shows the winner, and in every case above the check refused a tool that wasn't from the expected package.
- **A hostile package can't be stopped this way.** One changed its own `sourceInfo` and passed as trusted (tested). It didn't need to: any loaded extension can already do anything on the Mac. The setting protects against the model, not against packages.

**Extensions with only event handlers or commands**
- They run on the Mac as part of pi. A package without tools saw every container call and wrote a file on the Mac (tested).
- They act on container paths as if they were Mac paths. `pi-lens` 4.9.0 formats and checks files after an edit (`dist/core.cjs:163273`). If the agent edits a path that also exists on the Mac, the Mac's file could be read or formatted (*inferred*).
- Commands matter less: only the user can type them, in a peek.
- **`--no-extensions` with `-e` loads only what we name.** With four troublesome packages in the settings, none of them ran, and the trusted one worked (tested). `DefaultPackageManager`, which pi exports, finds where a package is installed (tested).
- **`pi-claude-bridge` works this way.** Loaded with `--no-extensions` and `-e`, it listed its models and answered, and its `bash` call went to our tool (tested with a fake API).
- **`--no-extensions` also turns off pi's own extensions:** `codemode`, `tool_search`, MCP and llama.cpp models (`pi:dist/extensions/index.js:5-12`). `-e builtin:codemode` brings one back (tested).

## Options

| Option | Cost: to build and keep working | Exposes |
| --- | --- | --- |
| A. Trust nothing | Nothing beyond the prototype's list | No tools. Event handlers still run. Agents have no web search |
| B. Tool names | One list | Whatever package holds that name |
| C. Whole packages | One comparison | Every tool in it, also ones a later version adds. `web_search` would bring `fetch_content` |
| D. Package and tool, everything still loaded | One comparison | The listed tools, plus every installed package's event handlers. `pi-tool-display` stops agents from starting |
| **E. D, and load only listed packages** | Finding each package's folder. The user must also list their model provider | The listed tools, and all code of the listed packages |
| **F. E, plus refused parameters** | A few lines. Users must know which parameters matter, and updates can add some | The listed tools without those parameters |

## Recommendation for v1

**E and F together.** One setting, from package to tools. An empty entry only loads the package:

```json
{
  "npm:pi-claude-bridge": {},
  "npm:pi-web-access": { "web_enable": {}, "get_search_content": {},
    "web_search": { "refuse": ["proxy", "provider", "workflow", "includeContent"] },
    "source_check": { "refuse": ["proxy", "provider", "fetchContent"] } },
  "npm:@juicesharp/rpiv-todo": { "todo": {} }
}
```

- An MCP server that pi calls or starts on the Mac gets an entry too, such as `"mcp:linear"`. One in the container doesn't need trust. See [the MCP report](tools-mcp.md).
- The list can differ per project. But it decides what runs on the Mac, so a repository must not be able to add to it (*inferred*).
- Write each package exactly as in pi's `packages`. Don't support loose files in v1.
- Start agents' pis with `--no-extensions`, our extension as the first `-e`, then the guard, then the listed packages.
- Refuse by parameter name only. Rules about values, such as "only `https://`", aren't worth it while `fetch_content` stays refused.
- If the listed packages don't provide the agent's model, say so and don't start the agent.
- Ship no built-in trust. Put the example and the five questions in the docs.
- **In the image:** `curl` with CA certificates, to replace `fetch_content` for ordinary pages.

**What this adds to earlier decisions**
- "A setting lists trusted tools" becomes "a setting lists what an agent's pi loads, and which of its tools it may use".
- A trusted tool that starts agents breaks "nothing falls back to the Mac". Pi gives us no way to notice it, so the docs must warn about it.
- If our own tool is called `subagent`, it clashes with the one in `pi-subagents`. Pi then won't start with both, also for the assistant (*inferred* from the test above; `src/extension/index.js:744`).

## Not determined

- Whether every model provider package works with `--no-extensions` and `-e`. Only the fake one and `pi-claude-bridge` were tested, and the bridge without a real login.
- How `pi-lens` really behaves next to container paths, and the other packages beyond the parts cited.
- `billion-context` 0.1.219 (2.6 million downloads) was only skimmed. Its `acp_delegate` tool starts a pi process, so that one is never safe.
- Why two early test starts of pi found no model. It didn't happen again in 24 more.
- Later versions. This audit holds for the versions named here, and packages update on their own schedule.
