# Existing pi memory extensions (checked 2027-01-01)

## Short answer

- Build nothing in v1. Several extensions already give a pi memory that outlives its conversation.
- The closest to "simplest worth having" is [`@aoshizuku/pi-memory`](https://github.com/AoShizuku/pi-memory): a `MEMORY.md` index plus topic files per repo, with no background LLM. It is young (0.2.0, 0 stars, 499 downloads/month).
- [`pi-hermes-memory`](https://github.com/chandra447/pi-hermes-memory) is the mature alternative, with documented cross-process locking, but it is large and writes automatically.
- `pi-observational-memory` and `pi-blackhole` address compaction within one session, not a new conversation.
- Avoid `pi-optchat` here: it gives subagents the profile's memory of the conversation and brings its own delegation.
- Installed extensions should also load in child pis unless spawned with extensions disabled (my inference; not tested).

## Findings

### Packages

"Size" is npm unpacked size/file count; downloads are last month (2026-12-02 to 31).

| Package | Release | Stars / downloads | Size; runtime deps | Store and scope | Writer | Into context |
|---|---|---|---|---|---|---|
| [pi-memory](https://www.npmjs.com/package/pi-memory) | 0.4.2, 2026-08-11 | 239 / 105k | 107 KB/6; none (qmd optional) | `~/.pi/agent/memory/`, user-wide | agent tool, exit summary | system prompt, snapshot |
| [pi-hermes-memory](https://www.npmjs.com/package/pi-hermes-memory) | 0.15.0, 2026-12-28 | 567 / 60k | 1.2 MB/90; 3 | `~/.pi/agent/`, user and project; Markdown + SQLite | agent, background review | policy in prompt, search on demand |
| [pi-observational-memory](https://www.npmjs.com/package/pi-observational-memory) | 3.1.4, 2026-09-20 | 786 / 16k | 223 KB/35; none | session ledger | background LLM | compaction summary |
| [pi-blackhole](https://www.npmjs.com/package/pi-blackhole) | 0.6.2, 2026-12-28 | 334 / 17k | 2.6 MB/155; tsup, typescript | session ledger, config under `~/.pi/agent` | background LLM | compaction summary, `recall` |
| [pi-optchat](https://www.npmjs.com/package/pi-optchat) | 0.16.2, 2026-12-28 | 466 / 95k | 1.4 MB/156; none listed | `~/.optchat/profiles/`, per profile | every message, compactor | fresh memory view each turn |
| [pi-sleep-agent](https://www.npmjs.com/package/pi-sleep-agent) | 0.8.31, 2026-12-19 | 32 / 1.45M (implausible as adoption, my inference) | 478 KB/22; Python, `claude` CLI | `~/.sleep/` | capture, LLM consolidation, human promotes | `context` hook |
| [@aoshizuku/pi-memory](https://github.com/AoShizuku/pi-memory) | 0.2.0, 2026-12-20 | 0 / 499 | 141 KB/21; none | `~/.pi/agent/memory/<repo id>/` (or in repo) | agent, with read/write | prompt section |

Also: [`@samfp/pi-memory`](https://github.com/samfoy/pi-memory) (SQLite, extraction at session end, 89 stars) and [`pi-memory-folders`](https://github.com/PF0110/pi-memory-folders) (menu of files, model writes them, 1 star).

**Notable open issues**
- pi-memory: lost writes ([#58](https://github.com/jayzeng/pi-memory/issues/58), 2026-11-01, from code reading, not reproduced): "Two Pi processes writing the same file can therefore overwrite each other's entry." Also no project scope (#57).
- hermes: duplicates between background and manual writes ([#168](https://github.com/chandra447/pi-hermes-memory/issues/168), #367); unbounded failure store (#285).
- observational: maintainer [seeking a collaborator](https://github.com/elpapi42/pi-observational-memory/issues/112) (2026-11-06); unbounded reflections (#116).
- blackhole: [parallelism](https://github.com/k0valik/pi-blackhole/issues/197). optchat: [children inherit other delegation extensions](https://github.com/jonaslsaa/pi-optchat/issues/274). sleep: no open issues.

### 1. What is worth remembering

@aoshizuku's [injected rules](https://github.com/AoShizuku/pi-memory/blob/main/src/prompt.ts) (read 2027-01-01): "It records what stays useful across conversations and cannot be read from the repo: who the user is, how they want you to work, project context code cannot show, and pointers to external systems." And: "Do not save what the repo already says: code patterns, architecture, git history, debug recipes, or AGENTS.md content."

### 2. Who writes it and when

- Model-driven, during work: @aoshizuku, pi-memory-folders.
- Automatic: [hermes](https://chandra447.github.io/pi-hermes-memory/learning/) reviews every 10 turns or 15 tool calls (after at least three user turns) and on detected corrections.
- Approval first: [sleep](https://github.com/aydinnyunus/sleep) keeps "permanent memory behind an explicit human approval step".

### 3. Who reads it, and the prompt cache

- **pi-memory**: the default snapshot is stable across turns, but it returns a replacement `systemPrompt`, which [#50](https://github.com/jayzeng/pi-memory/issues/50) (2026-09-30) says can cause cache misses alongside other extensions. Deletions refresh it; `per-turn` mode breaks the cache.
- **hermes**: appends a policy block; entries arrive by search. [Its docs](https://chandra447.github.io/pi-hermes-memory/memory/): "In policy-only mode, a stored rule only affects behavior if the agent decides to call `memory_search` before the action the rule would prevent."
- **@aoshizuku**: "built once per session and reused verbatim"; refreshed after compaction or explicit user edits.
- **observational, blackhole**: change context at compaction. Blackhole: "Subagent sessions are detected automatically and run **no OM workers or OM injection** by default".
- **optchat**: [subagents get](https://github.com/jonaslsaa/pi-optchat#subagents) "the profile's memory view". A headless run without a profile "is plain Pi with no OptChat memory"; `pi -p` or RPC on a busy profile [joins it](https://github.com/jonaslsaa/pi-optchat/blob/main/docs/connected-windows.md).
- **sleep**: adds provisional memory per request. Promoted memory goes to `~/.sleep/memory` ([source](https://github.com/aydinnyunus/sleep/blob/main/sleepkit/paths.py)), and the pi extension documents injecting only provisional. Promoted facts may never reach pi (my inference).

### 4. Where it lives

@aoshizuku defaults to outside the repo, with an id hashed from the `origin` URL ([source](https://github.com/AoShizuku/pi-memory/blob/main/src/paths.ts)), so worktrees should share one store (my inference). It has no user-wide memory. pi-memory-folders writes to `pi-memory/` in the current directory, so notes could vanish with a removed worktree (my inference).

### 5. Staying correct

- @aoshizuku: "When a memory names a file, function, or flag, verify it still exists before relying on it." It has a `/memory doctor` lint.
- hermes: "The current request, repository files, and tool output take precedence when they conflict." It consolidates oversized stores.
- sleep: ages entries by kind and reports contradictions.
- blackhole: optional supersede notes.

### 6. Evidence

**Measured (authors' own, synthetic)**
- [pi-memory-folders](https://github.com/PF0110/pi-memory-folders#evaluation) (read 2027-01-01): "memory-answerable **33/33** with the extension, **33/33** with memory files alone, **0/33** without memory". This tests recall of planted facts, not better work.
- Same README: "+22 tokens/turn with no memories, +123 with 3, +368 with 12".

I found no measurement in what I read showing any of these improves coding outcomes.

**Reported**
- Bloat: "~72k tokens of reflections in every request after 28 hours" ([observational #116](https://github.com/elpapi42/pi-observational-memory/issues/116), 2026-11-26).
- Injection: pi-memory-folders says project summaries "go straight into the system prompt with no trust gate".
- Secrets: hermes and @aoshizuku scan writes; @aoshizuku [admits](https://github.com/AoShizuku/pi-memory) writes through `bash` bypass it.

**Concurrent writers**
- hermes [claims](https://github.com/chandra447/pi-hermes-memory#reliability): "A memory write takes a cross-process lock, publishes atomically and reads the file back before reporting success."
- sleep's store uses file locks ([source](https://github.com/aydinnyunus/sleep/blob/main/sleepkit/store.py)).
- @aoshizuku has no memory-file lock that I saw. It blocks a full `write` that would drop index entries; simultaneous `edit`s could still race (my inference).

## What this suggests for a minimal v1

1. Write no memory code. Put stable rules in AGENTS.md, and have the assistant put task-relevant decisions into task text.
2. If a trial is wanted, install `@aoshizuku/pi-memory` at a pinned version. Reasons: plain files, per repo, shared by separate processes, no extra model calls, cache-stable. Limits: every child with `read` and `write` is also told to save; children without `write` get no memory; no user-wide scope; rare lost index lines are possible. Its README is in Chinese (injected rules are English).
3. Choose hermes instead if locking and user-wide memory matter more than simplicity. Turn background learning off at first (`reviewEnabled`, `correctionDetection`, flush settings).
4. Do not add observational memory to solve this; add it only if compaction loss alone is the pain.
5. Before adopting, test: two pis saving at once, a worktree agent, a subagent with restricted tools.

## Could not verify

- Nothing was installed or run. Child-process and concurrency behaviour comes from docs and selected source.
- GitHub's API was rate-limited. Stars come from shields.io; issue lists are first web pages, mostly titles.
- `pi.extensions` loading under our extension's spawn flags.
- Source line counts. Sizes include docs and build output.
- I searched only part of the large source files; I did not audit every package or every memory extension on npm.
- Why `pi-sleep-agent` downloads are so high.
- README quotes are undated pages, read 2027-01-01.
