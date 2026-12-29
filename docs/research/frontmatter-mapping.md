# How pi-subagents' frontmatter fields map to pi

Research for [issue 5](https://github.com/TxHawks/pi-rex-subagents/issues/5). Versions: `pi-subagents` 0.91.0, pi 1.12.0. This reports facts and options. It decides nothing.

**How to read the citations**

- `PS:` is a path in the `pi-subagents` package. `PI:` is a path in `@earendil-works/pi-coding-agent`.
- **[X1]** to **[X12]** are experiments I ran, listed [at the end](#experiments). Everything cited to a file comes from source or docs and was not run.
- _Inferred_ marks my own conclusions.

## Summary

- `pi-subagents` accepts 42 keys, which are 39 distinct fields because `alias`/`aliases`, `skill`/`skills` and `permission`/`permissions` are pairs (`PS:src/agents/agent-serializer.js:3-46`). Without the eight refused fields, 31 remain.
- **12 map to pi launch options, 13 need extension code and 6 have no meaning here.** Five of the 12 also need a small check or lookup (marked †).
- `permission` is an alias of the refused `permissions` (`PS:src/agents/agents.js:2143-2149`), so a refusal has to cover both spellings.
- Harder than they look: `defaultContext`, `inheritGlobalContext`, `tools`, `extensions` and `inheritSkills`.
- pi has no role files of its own, so finding and resolving them is all extension code.

## Every field

"Launch option" means building the `pi` command line, including the first message, is enough. "Needs code" means something must run in the starter or in the launched pi.

| Field | Default | What it does in 0.91 | Closest in pi 1.12 | Category |
|---|---|---|---|---|
| `name` | Required | Identifies the role. A file without `name` or `description` is skipped silently (`PS:src/agents/agents.js:2025-2027`) | None for lookup. `--name` sets the pi session's display name (`PI:docs/cli.md:104`) | Needs code |
| `package` | None | Prefixes the name: `code-analysis.scout` (`PS:src/agents/identity.js:18-21`) | None | Needs code |
| `description` | Required | Shown when listing roles | None | Needs code |
| `aliases`, `alias` | None | Extra names that find the role (`PS:src/agents/agents.js:454-484`) | None | Needs code |
| `tools` | pi's default tools, plus extension tools | Strict allowlist. A listed tool that is missing fails the run (`PS:src/runs/shared/child-tool-plan.js:237-263`) | `--tools` | Launch option † |
| `excludeTools` | None | Removes tools after `tools` is applied | `--exclude-tools` | Launch option † |
| `allowNestedSubagents` | Off | Adds the subagent tools without turning an omitted `tools` into an allowlist (`PS:docs/agents.md:493`) | Leave the launch tool in, or remove it with `--exclude-tools` | Launch option † |
| `allowedAgents` | No limit | Limits which roles it may start. An empty list allows none. Intersected with inherited limits (`PS:docs/agents.md:494`) | None | Needs code |
| `maxSubagentDepth` | 2 | Can only tighten the inherited limit (`PS:src/shared/types.js:138,186-190`) | None | Needs code |
| `model` | The starter's current model (`PS:src/runs/background/async-execution.js:1804-1815`) | Picks the model | `--model`. If the field is unset, the starter's model must be passed, or pi uses its own default (`PI:dist/core/sdk.js:93-104`) | Launch option |
| `thinking` | pi's own setting | Added to the model as `:level`, unless `model` already has one (`PS:src/runs/shared/child-tool-plan.js:47-56`) | `--thinking`. Here the flag beats a `:level` suffix, the opposite order **[X8]** | Launch option |
| `fast` | Unset | `true` adds `service_tier` (`priority` by default) to OpenAI Responses and Codex requests and fails on other APIs. `false` removes a fast tier another extension added (`PS:src/runs/shared/child-fast-mode.js:3-55`) | No flag. A `before_provider_request` hook can edit the request **[X9]** | Needs code |
| `systemPromptMode` | `replace` (`append` for `delegate`) | Replaces pi's base prompt or adds to it (`PS:src/runs/shared/child-launch.js:238-240`) | `--system-prompt` or `--append-system-prompt` | Launch option |
| `inheritProjectContext` | `false` (`true` for `delegate`) | Loads `AGENTS.md` and `CLAUDE.md` files | `--no-context-files` when `false` | Launch option |
| `inheritGlobalContext` | `false` | Also keeps the file in `~/.pi/agent`. No effect unless `inheritProjectContext` is `true` (`PS:docs/agents.md:501`) | No flag. A `before_agent_start` hook can filter it **[X4]** | Needs code |
| `inheritSkills` | `false` | Shows pi's discovered skills | `--no-skills` when `false` | Launch option † |
| `defaultContext` | `fresh` | `fork` starts from a copy of the starter's conversation. Falls back to `fresh` if there is nothing to fork (`PS:src/shared/fork-context.js:19-42`) | `--fork` can't choose where to stop. Cut a copy first, then use `--session` **[X7]** | Needs code |
| `skills`, `skill` | None | Lists the named skills in the prompt, even with `inheritSkills: false`. A missing one is only a warning (`PS:docs/agents.md:504,729`) | `--skill <path>` per skill, after finding each path by name | Launch option † |
| `skillPath` | None | Extra places to look for `skills` names. It loads nothing itself (`PS:docs/agents.md:505`) | None. `--skill <dir>` loads everything in the directory **[X3]** | Needs code |
| `extensions` | All normal extensions, for a background launch | Empty loads none. A list loads only those (`PS:docs/agents.md:495`) | `--no-extensions` plus `-e` per entry | Launch option |
| `subagentOnlyExtensions` | None | Loads these as well as the normal ones | `-e` per entry | Launch option |
| `defaultReads` | None | Starts the task with `[Read from: …]`, naming only files that exist (`PS:src/runs/background/async-execution.js:1787-1802`) | The same text in the first message. `@file` pastes the contents instead, and a missing file stops pi **[X12]** | Launch option |
| `output` | None | Tells it which file to write. If the file didn't change, saves its final reply there (`PS:src/runs/shared/single-output.js:103-120,298-325`) | None. The nearest v1 idea is the report's `details` file | Needs code |
| `timeoutMs` | None in an interactive session (`PS:src/runs/foreground/subagent-executor.js:2940-2946`) | Ends the run. Waiting for the supervisor doesn't count (`PS:docs/tool-reference.md:55`) | None. Options: a timer in the launched pi calling `ctx.abort()`, or the starter closing the pane | Needs code |
| `toolTimeoutMs` | 5 minutes for fast built-in tools, otherwise none | One slow tool call ends the **whole run** (`PS:src/runs/shared/tool-timeout.js:5-28`, `PS:src/runs/background/run-child-session.js:291-314`) | None. Same options, using the `tool_execution_*` events | Needs code |
| `async` | Background | Background or foreground | Everything runs in the background | No meaning |
| `acceptanceRole` | None | Mostly picks the default `acceptance` level (`PS:src/runs/shared/acceptance.js:53-88`), which v1 refuses. `read-only` also changes the `output` wording | None | No meaning (_inferred_) |
| `mutationTools` | None | Marks extension tools as writing files, for diagnostics only (`PS:docs/agents.md:515`) | None | No meaning |
| `outputMode` | `inline` | Returns the text or only its path | The report rules already decide this | No meaning (_inferred_) |
| `defaultProgress` | `false` | Asks for a `progress.md`, but only in chains and task lists. A single launch ignores it (`PS:src/runs/background/async-execution.js:1004-1008`; its single-launch path never reads it) | None | No meaning |
| `interactive` | `false` | Parsed, never enforced (`PS:docs/agents.md:516`) | None | No meaning |

† Also needs a check or lookup, explained below.

## Forking (`defaultContext: fork`)

**What `--fork` does.** It copies every entry in the file, abandoned branches included, and continues from the last line (`PI:dist/core/session-manager.js:756-777,1424-1471`). It takes no end point **[X7]**.

**During a launch, the last line is the unfinished launch call.** It is already on disk, even in the starter's first turn. With plain `--fork`, pi 1.12 fills the gap with an error result saying "No result provided" **[X7]**. So the request is well formed, but the new pi sees its own launch as a failed call. The repair is in pi's Anthropic, Bedrock, Google, Mistral and OpenAI code (`transformMessages` in `pi-ai/dist/api/transform-messages.js:138-213`). An extension that provides its own streaming may not have it.

**What worked**, both in the first turn and in a later turn with parallel calls **[X7]**:

1. Take `ctx.sessionManager.getBranch()` and find the last assistant message, the one holding the launch call. The fork ends at its parent entry.
2. Call `SessionManager.open(file, sessionDir, targetCwd).createBranchedSession(endId)`. This writes a new file, so two pis never share one.
3. Start `pi --session <new file>`.

The whole assistant message goes, including parallel calls that already finished. `pi-subagents` also cuts there, but by rewriting the file afterwards (`PS:src/shared/fork-context.js:79-107,165-187`).

**Side effects**

- `--session` runs in the directory stored in the file, not the pane's. The third argument to `open()` sets it **[X7]**.
- Without `--model` and `--thinking`, a fork keeps the starter's values, not pi's defaults **[X8]**.
- `pi-subagents` keeps forks out of the starter's own session folder, because `pi -c` would otherwise pick them up (`PS:src/shared/fork-context.js:138-150`).

**The prompt is a trade-off.** `pi-subagents` sends the starter's prompt and tools unchanged and puts the role in the first message, to reuse the prompt cache. In a fork it therefore ignores `systemPromptMode` and all three `inherit*` fields (`PS:docs/tool-reference.md:446-449`). In a separate pi:

- With no role flags, same directory and same extensions, the system prompt, tools and history were identical to the starter's **[X7]**.
- Adding `--append-system-prompt` changed the start of the request **[X7]**, so the starter's cache no longer matches. pi's docs say models that accept system messages mid-conversation can keep it (`PI:docs/extensions.md:657`).

## `tools` and the report tool

- `--tools` is strict. Tools it leaves out are not even registered (except MCP tools), and `pi.setActiveTools()` can't bring them back. **The report tool must be in the list**, including for `tools:` left empty **[X1]**.
- `--exclude-tools` beats `--tools`, and accepts `*` patterns. The report tool has to be protected from `excludeTools` too **[X1]**.
- **Unknown names are ignored silently**, with exit code 0 **[X1]**. Failing the launch, as `pi-subagents` does, needs a check inside the launched pi.
- With `tools` omitted, extension tools are active by default. That includes this extension's own launch tool, unless it is excluded **[X1]**.

Some entries need translating:

| Entry | Meaning in `pi-subagents` | For pi |
|---|---|---|
| `contact_supervisor` | Its report channel | This extension's report tool (settled in the map) |
| `subagent` | All nine of its tools (`PS:docs/agents.md:610`) | This extension's launch tool |
| A path, `.ts` or `.js` | An extension to load (`PS:src/runs/shared/child-tool-plan.js:87-89`) | `-e` |
| `mcp:server/tool` | That MCP tool, declared to the model | `mcp__server__tool`, but the model only sees it if the server has `direct` exposure. The default is `codemode`, and then it is missing **[X10]** |
| `+name`, `-name` | Rejected | Can't be mixed with plain names **[X1]** |

If `skills` is set, `pi-subagents` adds `read` to the allowlist (`PS:docs/agents.md:727`). pi lists skills only when `read` or `bash` is available **[X3]**.

## Prompt fields, separately and combined

The flags work independently of each other **[X2]**:

| Flags | Base prompt | User's `APPEND_SYSTEM.md` | Global context file | Project context files | Skills |
|---|---|---|---|---|---|
| None | pi's, or `SYSTEM.md` | Yes | Yes | Yes | Yes |
| `--append-system-prompt R` | pi's, or `SYSTEM.md`, then R | **No** | Yes | Yes | Yes |
| `--system-prompt R` | R | **Yes** | Yes | Yes | Yes |
| `--system-prompt R --append-system-prompt ""` | R | No | Yes | Yes | Yes |
| Add `--no-context-files` | – | – | No | No | – |
| Add `--no-skills` | – | – | – | – | No |

- **`replace` needs both prompt flags** to match `pi-subagents`, which never passes on `APPEND_SYSTEM.md` (`PS:src/runs/shared/child-session.js:499-501`).
- **`replace` also drops pi's tool list and rules.** A tool's `promptSnippet` and `promptGuidelines` then never reach the model **[X2]**, so anything it must know about reporting belongs in the tool's description or the role text.
- **`inheritProjectContext: true` with the default `inheritGlobalContext: false` has no flag.** pi loads all context files or none. Removing the global one in `before_agent_start` worked **[X4]**. All three role files here use this combination.
- **`--no-skills` leaks.** Skills that an extension adds through `resources_discover` still appear. Clearing `systemPromptOptions.skills` in the same hook removed them **[X3]**, **[X4]**.
- Both prompt flags accept a file path, which avoids very long command lines (`PI:docs/cli.md:233-236`).

## `extensions` and `subagentOnlyExtensions`

| Role says | Flags |
|---|---|
| `extensions` omitted | `-e <this extension>` |
| `extensions:` empty | `--no-extensions -e <this extension>` |
| `extensions: a, b` | `--no-extensions -e <this extension> -e a -e b` |
| `subagentOnlyExtensions: c` | Add `-e c` to any of the above |

All **[X5]**, except where cited:

- Passing `-e <this extension>` is safe when it is also installed. The same file, or a symlink to it, loads once. **A second copy of it stops pi**, because two extensions can't register the same tool name.
- One broken extension or missing `-e` path stops pi with exit code 1 (`PI:dist/main.js:837-845`). That includes the user's own extensions, so a launch can fail for reasons unrelated to the role.
- `--no-extensions` also removes pi's built-in ones: MCP, `codemode` and `tool_search`. `-e builtin:codemode` brings one back.
- `--no-extensions` also removes models that come from an extension, and pi then exits with "Model not found" **[X8]**.
- Only entries starting with `./` or `../` are relative to the role file (`PS:src/agents/agents.js:2004-2015`). pi resolves `-e` from the working directory (`PI:docs/cli.md:221`), so pass absolute paths.

## Where role files are found, and which wins

Lowest to highest priority in `pi-subagents` (`PS:src/agents/agents.js:2500-2530`). **[X11]** confirmed levels 1, 3 and 4, except the environment variable. Packages are from source only.

1. Built in.
2. Packages. The first one found wins: project first, then user, then global npm (`PS:src/agents/agents.js:357-398,2661-2668`).
3. User, where later beats earlier: `PI_SUBAGENT_EXTRA_AGENT_DIRS`, the user's `agentScanDirs`, `~/.pi/agent/agents`, **`~/.agents`**.
4. Project, where later beats earlier: the project's `agentScanDirs`, `.agents`, `.pi/agents`.

`~/.agents` is missing from its docs (`PS:docs/agents.md:19-24`), yet it beats `~/.pi/agent/agents`. The project is the nearest parent directory with a `.pi` or `.agents` folder, stopping before the home directory (`PS:src/agents/agents.js:586-662`). Folders are searched recursively, skipping `.agents/skills`.

**Name clashes [X11]**

- A higher level replaces the whole role. Fields are not merged.
- Two files with the same name in one folder: the last path alphabetically wins, silently.
- Lookup tries the full name, then the name without its `package`, then aliases. Two roles with the same alias give an error.
- A role with an invalid value blocks lower-priority roles of the same name, so the launch fails instead of using another file.
- Unknown fields give no warning, and a misspelled `systemPromptMode` silently becomes `replace`.
- In an untrusted project, project roles are ignored.

`pi-subagents` can also change roles from settings, through `subagents.agentOverrides` and several defaults (`PS:docs/agents.md:226-254`). A role file alone may not show what a user gets today.

**A smaller precedent:** pi's own example extension reads only `~/.pi/agent/agents` and the nearest `.pi/agents`. The project wins, and project roles are off by default (`PI:examples/extensions/subagent/agents.ts:115-147`, `PI:examples/extensions/subagent/index.ts:623`).

## What else a launch must handle

- **Trust.** In a folder with no saved trust decision, interactive pi asks "Trust project folder?" and waits **[X6]**. In a hidden pane nobody sees it. `--approve` or `--no-approve` skips the question. The starter's own answer is in `ctx.isProjectTrusted()`.
- **First message.** Text starting with `@` is read as a file name, even after `--` **[X12]**.
- **Resuming.** Tool, prompt, skill, extension and trust flags are not saved in the pi session, so resuming must pass them again (`PI:dist/cli/args.js:15-49`).

With `machine: "local"`, `pi-subagents` already starts a separate pi in a rex tab. It passes only `--no-skills`, `--no-prompt-templates`, `--no-context-files`, `--model`, `--exclude-tools` and `--session`, and applies the role's tools and prompt from inside the launched pi. It refuses forks, extension paths and `fast` there (`PS:src/runs/shared/herdr-placed-run.js:47-86`, `PS:src/extension/herdr-pi-bridge.js:70-91,198-205`).

## The three role files in this repo

- None uses a refused field.
- `reviewer` lists `watchdog_diff`, which only `pi-subagents` provides (`PS:src/watchdog/diff-tool.js:4`). A strict check for missing tools would fail it.
- `worker` lists `subagent`, so it needs the translation above.
- `researcher` and `worker` use `claude-bridge/*` models, which come from an extension. With `--no-extensions`, `pi --list-models claude-bridge` finds none here, so they couldn't start.
- `researcher` uses web tools from `pi-web-access`, installed here as a project package, so it needs the project to be trusted.

## Not determined

- Whether providers added by extensions, such as `claude-bridge`, repair an unanswered tool call. Testing it costs model tokens.
- Whether a real OpenAI model honours `fast` set through the hook. I only confirmed that the hook changes the request.
- How any of this behaves inside a real rex pane. Interactive mode was only checked for the trust prompt and `--tools`. The rest ran in print mode, which builds its session with the same code (`PI:dist/main.js:663-809`).

## Experiments

X1 to X10 and X12 used pi 1.12.0 with a temporary home, `--agent-dir` and `--session-dir`, and a fake model server on localhost that recorded each request. X11 called `pi-subagents`' code directly. Only the `--list-models` check above used the normal setup. No model tokens were spent and no settings were changed.

| | What I ran | Result |
|---|---|---|
| X1 | `--tools` with unknown, unlisted, late-registered, empty and `+name` entries; `setActiveTools()`; `--exclude-tools` with names and patterns | Unknown names ignored. Unlisted tools unregistered and not recoverable. Late tools work if listed. Empty means no tools. Mixing `+name` with names exits 1. Exclusion wins |
| X2 | Both prompt flags, alone and with `--no-context-files` and `--no-skills`, with `SYSTEM.md`, `APPEND_SYSTEM.md` and both kinds of `AGENTS.md` present | The table above. `--system-prompt ""` falls back to pi's own prompt |
| X3 | `--no-skills` with `--skill <file or directory>`, with `--tools grep` or `bash`, and with an extension using `resources_discover` | `--skill` still loads, and a directory loads all its skills. Skills with `disable-model-invocation` stay hidden. No skills listed with only `grep`. The extension's skill still appeared |
| X4 | A `before_agent_start` hook editing `systemPromptOptions.contextFiles` and `.skills` | Removed only the global context file, and the leaked skill |
| X5 | `-e` with the same file, a symlink, a copy and a missing path; `--no-extensions`; a broken user extension | As described above |
| X6 | An undecided project in print mode and in a real terminal; `--approve`; `--no-approve` | Print mode treats it as untrusted. The terminal waits at the prompt. Context files load either way |
| X7 | A tool that forks its own pi session while running, in the first turn and in a later turn with parallel calls; `--fork` on a file with an abandoned branch; `--session` from another directory | As described above |
| X8 | `--model` and `--thinking` on fresh and forked sessions; unknown values; an extension's model with `--no-extensions` | Unknown model exits 1. An unknown thinking level only warns |
| X9 | A `before_provider_request` hook adding `service_tier` | The field was in the request |
| X10 | A real local MCP server with `--tools read,mcp__srv__get` | Default exposure: tool not declared. `direct` exposure: declared |
| X11 | `pi-subagents`' own discovery functions on temporary folders with clashing roles, in a trusted and an untrusted project | As described above |
| X12 | A first message with `@file`, a missing `@file`, and `-- "@alice please look"` | The file's contents were pasted in. The other two exit 1 with "File not found" |
