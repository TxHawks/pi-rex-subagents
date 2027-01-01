# Agent-Native: how agent information is saved

## Short answer

- The article's design is two files: fixed instructions and a short state note that the agent **replaces** after each run. No wiki or search.
- It is meant for long-running scheduled loops, not a supervising assistant. Applying it here is my inference.
- The note holds a checkpoint, open work and what the next run needs. Older detail is fetched on demand.
- Size is controlled by replacing plus a cap: "under 10 lines" in the article, 80 lines / 4,000 characters in the author's mod.
- The measured savings are the author's own, with no published data, and concern cost. They do not show that memory improves work.
- Neither file has dating, verification or superseding. The site's other products add approval, revision checks and supersede links.

Sources: [the article](https://www.agent-native.com/articles/the-hidden-cost-of-agentic-loops/) (Steve Sewell, 2026-12-30; date from search metadata, matching the [publishing PR](https://github.com/BuilderIO/agent-native/pull/12878)). Docs and repo files below are undated, read 2027-01-01.

## 1. What is worth remembering

Article: "What’s still open? What did it learn that’ll save the next run a bunch of work?" From one debugging problem: "“give me a short summary” lost important details. Asking for the exact cause, fixes we’d ruled out and the test that would prove it was fixed kept everything I checked."

The repo's [capture-learnings skill](https://github.com/BuilderIO/agent-native/blob/main/.agents/skills/capture-learnings/SKILL.md) excludes "Things obvious from reading the code", "Temporary debugging notes", "Anything already in AGENTS.md, shared LEARNINGS.md, or skills" and "Ephemeral task details (use tasks/plans instead)". On placement: "Put stable always-on policy in shared `AGENTS.md`; put learned facts and evolving conventions in shared `LEARNINGS.md`."

## 2. Who writes it, and when

- Article: a human writes `thread-instructions.md` once. The agent writes the state: "After a successful check, replace thread-state.md with the latest checkpoint, open work and anything you learned that the next run needs."
- Skill: "At the natural stopping point of a meaningful multi-turn task, review the conversation for durable preferences, corrections, decisions..."
- Skill: personal facts are saved "without asking"; "Shared learnings need approval for each write."
- [Dispatch "Dreams"](https://www.agent-native.com/docs/template-dispatch-features/) is a separate review pass: "shared and workspace-level changes stay reviewable rather than being applied silently."

## 3. Who reads it, and how

- Article: a fresh session reads both files; "Fetch older details only if you need them."
- [Agent Resources](https://www.agent-native.com/docs/agent-resources/): `AGENTS.md`, shared `LEARNINGS.md` and personal `memory/MEMORY.md` load every turn; `context/` files are "Indexed every turn, read when relevant". The skill adds topic files under `memory/`: "the index is loaded every conversation".
- [Mod README](https://github.com/BuilderIO/agent-native/blob/main/mods/t3/thread-compaction/README.md): the note loads "as fenced passive data", and "New workers do not inherit compaction mode or Loop notes."

## 4. Where it lives

- Article: two files in a folder the scheduled task points at.
- Mod: "stored per-thread inside T3's orchestration database (never in shared repo files or live settings), scoped to the thread's project and worktree".
- Agent Resources: database rows with personal, shared and workspace scopes; "the most specific scope wins".

## 5. How it stays correct and small

- Mod: "bounded replace-only per-thread Markdown note (max 4,000 chars, 4,096 UTF-8 bytes, 80 lines)"; "Nothing is auto-summarized"; writes can be guarded by an expected revision number.
- Agent Resources: a stale checked write fails with `save_conflict`, but "A write without a revision still replaces whatever is there."
- Skill: "Read before updating — if a memory exists, read it first and merge".
- [Brain](https://www.agent-native.com/docs/template-brain-knowledge/), a company-knowledge app: entries show confidence, cited evidence and "when a newer entry replaces an older one — a link showing what it supersedes."
- Promotion (skill): "When a memory is referenced repeatedly, it may belong in AGENTS.md or a skill".

I found no rule in the pages read for expiring durable memories or re-verifying them against changed code.

## 6. Evidence

**Measured by the author** (method thinly described):

- Latest list snapshot instead of list history: "Claude picked the right conversations all 42 times. With the snapshot, figuring out where to look cost **68% less**."
- Fresh session with no handoff: "**58% fewer tokens. 33% more expensive.**" Median cost rose on all three loops tried.
- Handoff versus focused compaction, same debugging test: "**65% less**" in Claude Code; "**79% fewer input tokens**" on Codex's first request.
- Compaction: median 365k to 87k tokens over 417 Claude compactions; a 75k limit in Codex gave "Ten compactions in seven minutes."

**Opinion or advice:** "Starting fresh is only half of it. You have to control what it starts with." And: "**Everyday coding.** Leave the defaults alone."

**Cited sources checked:**

- [Pricing](https://platform.claude.com/docs/en/about-claude/pricing): confirms Opus 5.6 at $4 input, $20 output, $0.20 read, $8 one-hour write, so "40 times" holds.
- [Caching](https://code.claude.com/docs/en/prompt-caching): confirms "Each request that hits the cache resets the timer". The one-hour default covers the main conversation within plan usage; subagents default to five minutes.
- [Desktop tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks): confirms it "starts a fresh session when a task is due". [`/loop`](https://code.claude.com/docs/en/scheduled-tasks) is session-scoped. The handoff files are the author's pattern; I saw no such feature there.

**Risks the site addresses** (design claims, not measurements): [Dreams](https://www.agent-native.com/docs/template-dispatch-developers/) treats transcript evidence as "external, untrusted", truncates it, redacts secrets and strips fake context markers. The skill bans "credentials, or secrets" in learnings.

## What this suggests for a minimal v1

All of this is my inference.

- **One Markdown file per user per project, outside the repo.** No wiki, links, index or search. Cross-project preferences stay in the user-level AGENTS.md.
- **Content:** decisions, corrections and preferences not recorded elsewhere, plus open work with pointers (issue, PR, agent). No code facts, AGENTS.md copies or history.
- **Writer:** the assistant, when the user decides or corrects something and when a piece of work ends. It writes without asking, says so in one line, and the user can edit the file. AGENTS.md changes need approval.
- **Replace, don't append.** Read first, rewrite, remove what is done or superseded. Enforce a cap in code (about 80 lines / 4,000 characters) and reject oversize writes.
- **Reader:** only the assistant, at conversation start and after compaction, framed as dated notes to verify, not instructions. Agents and subagents get relevant facts in their task text.
- **Correctness:** date each entry and link its source. No linter or separate pass.
- **Concurrency:** if two assistants can share a project, refuse a write when the file changed since it was read.

## Could not verify

- The author's measurements; I found no data or scripts, and the publishing PR's file list shows none.
- The OpenAI, Gemini, Codex, Antigravity and `/compact` command pages the article cites were not checked.
- The mod's source code was not read; its behaviour above comes from the README.
- I found no site article devoted to memory. The [articles index](https://www.agent-native.com/articles/) lists unrelated titles besides this one; the other material is product docs.
