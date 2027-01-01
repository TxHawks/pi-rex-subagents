# Persistent memory for coding agents: other strong sources (accessed 2027-01-01)

## Short answer
- Shipped memories keep only what the code and instruction files don't say, and treat it as a hint. Rules go in AGENTS.md.
- Context files add cost (20%+) with no significant success gain in the largest study. Repo overviews don't help.
- Memory benchmarks are mixed to negative for coding tasks. Vendor A/B data (GitHub) is positive.
- Stale text gets followed. Copilot counters it with citations, check-before-use and expiry.
- Memory is a persistent injection channel, so limit who can write it and from what.
- No study I found measures an orchestrating assistant. The case for one here is continuity, not task success (inference).

## What to remember, and what goes elsewhere
- [Claude Code memory docs](https://code.claude.com/docs/en/memory) (undated): "Claude skips anything it can derive from the codebase, such as architecture, file paths, or debugging fixes. It also skips anything your CLAUDE.md files already say." It keeps preferences, corrections, references, and "ongoing work, deadlines, and decisions that Claude can't derive from the code or git history".
- [Codex memory docs](https://developers.openai.com/codex/memories) (undated): "Keep required team guidance in `AGENTS.md` or checked-in documentation. Treat memories as a helpful recall layer".
- [Copilot docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory) (undated): "Copilot is instructed not to store short-lived or task-specific instructions".

## Who writes it and when
- Claude Code writes during the session, unasked: "Claude doesn't save something every session." ([docs](https://code.claude.com/docs/en/memory))
- Codex writes in a background pass: "Codex skips active or short-lived sessions, redacts secrets from generated memory fields, and updates memories in the background". It is "off by default". ([docs](https://developers.openai.com/codex/memories))
- Copilot stores memories as a by-product of work, via a tool call ([GitHub blog](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/), ~Jan 2026, updated 2026-11-12).

## Who reads it and how
- Claude Code uses an index: "the first 200 lines or 25KB of `MEMORY.md`, whichever comes first, load at session start"; topic files are read on demand ([docs](https://code.claude.com/docs/en/memory)). Subagents can have their [own memory](https://code.claude.com/docs/en/sub-agents).
- Claude API [memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool) (undated) injects "ALWAYS VIEW YOUR MEMORY DIRECTORY BEFORE DOING ANYTHING ELSE."
- Copilot shares one pool across agents and puts "the most recent memories for the target repository" in the prompt ([blog](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)).

## Where it lives
- Claude Code: `~/.claude/projects/<project>/memory/`, outside the repo; "all worktrees and subdirectories within the same repo share one auto memory directory" ([docs](https://code.claude.com/docs/en/memory)).
- Codex: under `~/.codex` ([docs](https://developers.openai.com/codex/memories)).
- Copilot: server-side; repository facts are shared, preferences are per user ([docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory)).

## How it stays correct
- Copilot: "Instead of offline memory curation, we store memories with **citations**", checked before use ([blog](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)). Unreinforced memories expire; "The default expiry period is 90 days." The check "does not guarantee that it will recognize every outdated fact." ([docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory))
- Claude Code stamps a `modified` time on memory files with frontmatter, and asks Claude to "merge or drop stale entries" near the size limit ([docs](https://code.claude.com/docs/en/memory)).

## Evidence

### Measured
- **Context files**, [Gloaguen et al.](https://arxiv.org/abs/2602.11988) (2026-02-12, v3 2026-09-29):
  - LLM-written: "the average resolution rate is reduced by 0.5% and 2%" (two benchmarks, not significant).
  - Developer-written: "improve agent performance by 2.4% on average (p=21%)", with cost up at most 19%.
  - With other docs removed, LLM-written files "consistently improve performance by 2.7% on average".
- [Khatri](https://arxiv.org/abs/2607.27250) (2026-07-28, 288 runs): "Context strategy does not measurably move correctness".
- [Lulla et al.](https://arxiv.org/abs/2601.20404) (v2 2026-03-30): AGENTS.md went with 28.64% lower median runtime and 16.58% fewer output tokens.
- **Memory benchmarks:**
  - [VibeMemBench](https://arxiv.org/abs/2609.23570) (2026-09-20): "eleven of twelve solver and system pairings fail to exceed the matched memory-off baseline", although injecting verified history directly gained 1.1 to 4.5 points on four of five solvers.
  - [MemDev-Bench](https://arxiv.org/abs/2610.27524) (2026-10-20): memory mainly helps localization and editing, but "also causes failures on otherwise solvable tasks".
- **GitHub, self-reported** ([blog](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)): "7% increase in pull request merge rates (90% with memories vs. 83% without)"; code review positive feedback 77% vs 75%.
- **Learned playbooks**, [ACE](https://arxiv.org/abs/2510.04618) (arXiv 2025-10; not a repo-coding benchmark):
  - AppWorld average, DeepSeek: base 42.4, online Dynamic Cheatsheet 51.9, online ACE 59.5 (the ACE figure includes offline warmup; 56.1 without).
  - With GPT-OSS-120B, Dynamic Cheatsheet fell below base (33.1 vs 34.6).
  - Without reliable feedback, "the constructed context can be polluted by spurious or misleading signals".
- **Staleness:**
  - [Sheikh](https://arxiv.org/abs/2612.33355) (2026-12-20): stale notes in AGENTS.md had more detected influence than the same note in a code comment (+38 points, Sonnet 5.5). The primary test (value in final patch) was not significant. A "trust the code" line showed no reduction.
  - [Mehtiyev et al.](https://arxiv.org/abs/2611.09802) (2026-11-06): "agents follow stale guidance when it is relevant to their tasks", and "none repaired the underlying instruction file".

### Known failures
- [Cisco](https://blogs.cisco.com/ai/identifying-and-remediating-a-persistent-memory-compromise-in-claude-code) (~March 2026): an npm postinstall script poisoned Claude Code's MEMORY.md across projects. Claude Code v2.1.50 "removes user memories from the system prompt".
- [Pulipaka et al.](https://arxiv.org/abs/2605.15338) (2026-05-14): content in documents, webpages or repos got fabricated memories written "up to 99.8% on GPT-5.5".
- [PMPA](https://arxiv.org/abs/2609.13889) (2026-09-12): on Claude Code, 66.9% injection and 81.7% cross-session attack success.
- **Removed feature:** Cursor. "The Memories feature was intentionally removed starting from version 2.1.x." ([forum reply](https://forum.cursor.com/t/are-my-memories-gone/144057), 2025-11-25), with export to Rules. Removed memories [kept reaching context](https://forum.cursor.com/t/cant-clear-memories/148254) with no UI to delete them (2026-01-07).

### Vendor claims (not independent)
- GitHub seeded false memories: "agents consistently verified citations" ([blog](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)). No counts given.

## What this suggests for a minimal v1 (all inference)
1. **Not a wiki.** One Markdown file per project, per user, outside the repo, shared across worktrees. Cap it (say 100 lines) and always load it into the assistant.
2. **Contents:** only what can't be derived from code, git, issues or AGENTS.md: decisions not yet recorded elsewhere, pointers (work → issue/PR), corrections. For a standing preference or rule, propose an AGENTS.md edit and ask.
3. **Writer:** the assistant only, at the moment of the decision or correction, announced in one line. No background or end-of-session pass. Never copy in text from web pages, issues or agent output without the user's approval. No secrets.
4. **Entry:** one line with date and source (issue, PR, commit or "user said").
5. **Workers:** don't load it into agents or subagents. The assistant puts the relevant lines into the task text.
6. **Correctness:** check the source before relying on an entry; edit or delete superseded ones in place; move entries out once an ADR, issue or AGENTS.md holds them. No linting or expiry machinery in v1.
7. **Test it:** after a few weeks, count entries actually used or found wrong. If few are used, delete the feature.

## Could not verify
- Why Cursor removed Memories: no official statement found. A user's guess that they were "almost no different than .mdc files" is not Cursor's reason. I also did not confirm that the forum responder is staff.
- Windsurf: [its docs](https://docs.devin.ai/windsurf/plugins/cascade/memories) say Cascade "can automatically generate and store memories". A third-party claim that the newer default agent has no memories is unconfirmed.
- Whether Claude Code's main auto memory reaches non-fork subagents: the subagent page did not say in what I retrieved.
- Papers other than Gloaguen and ACE: abstracts only. None of the recent preprints checked for peer review, apart from Khatri (REALM 2026 workshop).
- No measurements found on conflicting writers, or on memory for a delegating assistant.
