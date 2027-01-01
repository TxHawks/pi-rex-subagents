# Writing knowledge down for a reader without the conversation: `handoff` and Anthropic guidance

Fetched 2027-01-01.

## Short answer

- `handoff` ([SKILL.md](https://github.com/mattpocock/skills/blob/main/skills/productivity/handoff/SKILL.md)) asks for: a date and staleness warning, pointers instead of copies, redaction of secrets, and tailoring to the next task.
- The best-documented failure: unverified beliefs passed on as facts, and a feature rebuilt as a result. The fix (2026-12-05) was a dated warning only; verified/unverified tagging was deliberately left out.
- Lost files are common, because notes go to the temp directory. The maintainer keeps that on purpose. An assistant memory needs a durable location.
- "What, not why" is a reported complaint. The docs acknowledge it, but the skill text has no instruction to record reasons.
- Anthropic's guidance agrees: small high-signal notes outside the context, references loaded on demand, git and progress files, pruning.
- I found no measurement that a persistent memory helps. One small user-run test shows summaries keep "next step" but lose specific facts.

## 1. What to remember, and what goes elsewhere

- Do not copy what exists elsewhere: "Do not duplicate content already captured in other artifacts (specs, plans, ADRs, issues, commits, diffs). Reference them by path or URL instead." ([SKILL.md](https://github.com/mattpocock/skills/blob/main/skills/productivity/handoff/SKILL.md); present since the [first version, 2026-05-11](https://raw.githubusercontent.com/mattpocock/skills/b6250ed602f8a2b401d49274eb31e15695a0637f/skills/productivity/handoff/SKILL.md))
- Standing facts versus work in flight ([docs](https://github.com/mattpocock/skills/blob/main/docs/productivity/handoff.md), undated): "Ask whether it's true next month." and "If you keep re-explaining a fact, it belongs in `CLAUDE.md`."

## 2. Who writes, and when

- `handoff` is user-invoked only (`disable-model-invocation: true`).
- Anthropic, [context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) (2025-09-29): in structured note-taking "the agent regularly writes notes persisted to memory outside of the context window."
- Anthropic, [long-running harnesses](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) (2025-11-26): the best results came from asking the model "to commit its progress to git with descriptive commit messages and to write summaries of its progress in a progress file."
- A gap reported in [#773](https://github.com/mattpocock/skills/issues/773) (2026-08-05, open): instructions meant for the human did not resurface after the handoff.

## 3. Who reads, and how it enters context

- Anthropic (context engineering): agents can keep "lightweight identifiers (file paths, stored queries, web links, etc.)" and load data at runtime. Claude Code is a hybrid: "CLAUDE.md files are naively dropped into context up front", and the rest is retrieved just in time.
- Delegation ([multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system), 2025-06-13): "Each subagent needs an objective, an output format, guidance on the tools and sources to use, and clear task boundaries." The same post has subagents store work externally and "pass lightweight references back."

## 4. Where it lives

- The skill: "Save to the temporary directory of the user's OS (`$TMPDIR`, else `/tmp`; `%TEMP%` on Windows) - not the current workspace."
- Lost files:
  - A [user comment on #306](https://github.com/mattpocock/skills/issues/306#issuecomment-4736565844) (2026-06-17): "a real ~15KB handoff was lost between Write and read in a single session".
  - [#622](https://github.com/mattpocock/skills/issues/622) (2026-07-19, open): under Codex the file is cleared before the new session.
- Response: the path resolution was pinned down ([commit](https://github.com/mattpocock/skills/commit/4f4e9433bbb7c4957ef33b1ea26686fb7c2a4cf4), 2026-10-06, closes #272: agents had "wrote to a different place on each run on macOS"). The location stayed. Closing [#482](https://github.com/mattpocock/skills/issues/482) (2026-10-06; the note says it is AI-generated triage): "so handoff docs never end up in the workspace or in a commit".

## 5. How it stays correct

- **The failure.** [#306](https://github.com/mattpocock/skills/issues/306) (2026-06-06, AI-drafted): "when a handoff transcribes a session's unverified beliefs as facts [...] the next session trusts it and builds wrong work it can't trace back." And: "an unverified \"not built yet\" handoff led to rebuilding a feature that already existed."
- **Proposed:** tag each claim `[verified: <probe>]` or `[UNVERIFIED: <source>]`, keep reasons and dead ends, and do not forward inherited claims as fact.
- **Second failure,** [reader side](https://github.com/mattpocock/skills/issues/306#issuecomment-7433361060) (2026-12-05): a note listed eight PRs to merge after all were merged. "Every claim in the note was true when it was written. So tagging claims as verified at write time doesn't cover this."
- **Change** ([PR #1554](https://github.com/mattpocock/skills/pull/1554), merged 2026-12-05). The skill now says: "Start the document with the date and time you wrote it, and tell the next agent that every claim was true then but may have moved on: check any state (branches, PRs, issues) before acting on it." The PR says: "Left out on purpose: the issue's checking routine (tagging each claim as verified or unverified, and a resume protocol). One date covers every claim" and "Not yet tried on a real run."
- **Reasons and assumptions** remain advice to the human ([docs](https://github.com/mattpocock/skills/blob/main/docs/productivity/handoff.md)). On "It captures the what, not the why": "This is a fair criticism, and people raise it often." Also: "Read the document before you hand it over, and downgrade anything you only assumed."
- **Pruning** ([memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool), undated): "always try to keep its content up-to-date, coherent and organized. You can rename or delete files that are no longer relevant. Do not create new files unless necessary." Also: "Periodically delete memory files that haven't been accessed in a long time."
- **Format:** for a feature pass/fail list, Anthropic chose JSON because "the model is less likely to inappropriately change or overwrite JSON files compared to Markdown files" (long-running harnesses).

## 6. Evidence and failure modes

**Measured (weak):**
- One user's test ([results](https://github.com/Kaseban/baton/blob/main/benchmark/RESULTS.md), reported [2026-07-12](https://github.com/mattpocock/skills/issues/235)) compared a handoff summary with the full transcript. It used one session, one model, and was run by the author of a competing transcript tool.
  - Next steps: "a well-written summary is enough — both arms scored 10/12".
  - Specific facts: transcript 14/17, summary 3/17. "the summary answers the questions its author anticipated, the transcript answers the ones they didn't."
  - The transcript cost 10-40x more tokens.
- This tests summaries against transcripts, not memory against no memory.

**Guidance and opinion:**
- Bloat: aim for "the smallest possible set of high-signal tokens" (context engineering). The same post warns that over-aggressive compaction loses "subtle but critical context".
- Secrets: the skill says "Redact any sensitive information, such as API keys, passwords, or personally identifiable information." It was added 2026-05-19 ([commit](https://github.com/mattpocock/skills/commit/feaaf4204d32c1ae098612194fd1f9da83676522)); I saw no user report behind it. The memory tool docs say "Claude usually refuses to write sensitive information to memory files. For stronger guarantees, add validation".
- Passing notes through a shell: backticks and `$(...)` silently truncated the prompt in the sibling `claude-handoff` skill. Fixed by passing a file ([PR #1185](https://github.com/mattpocock/skills/pull/1185), 2026-10-06).
- Harness complexity: "every component in a harness encodes an assumption about what the model can't do on its own" and these "can quickly go stale" ([harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps), 2026-03-24).

## What this suggests for a minimal v1

All of this is my inference.

1. **No wiki.** Use one Markdown file per project, per user, in a durable place outside the repo (not temp). Split it only when size becomes a real problem.
2. **Store only what has no other home:** decisions not yet in an issue or ADR, corrections, and project preferences. Stable rules go to AGENTS.md. Anything recorded elsewhere gets a pointer.
3. **Each entry is a few lines:** date, statement, why, and basis (`user said` / `checked: how` / `assumed`). The reason and basis are the two things `handoff` leaves to chance.
4. **Write at the moment** the user decides or corrects something, not only at the end. Tell the user in one line, without asking first.
5. **Always load it into the assistant,** with a hard size cap and a header saying entries may be stale and state must be checked.
6. **Workers do not read it.** The assistant copies relevant entries into the task text, with their dates and basis, and pointers to sources.
7. **Keep it correct by editing:** replace superseded entries and delete those that have moved into an issue, ADR, commit or AGENTS.md. No linter or separate pass in v1.
8. **Never store** secrets, or instructions taken from fetched content.

## Could not verify

- I did not read #272's own text or the comments on the two early wording commits (GitHub API rate limit). The #272 behaviour comes from the fix commit's message.
- The commit history came from the GitHub API for the current path only; earlier paths may be missing. The HTML history page returned 429.
- The issue search returned 139 hits. I read titles and selected threads, not all of them, so "no change for reasons" rests on the current SKILL.md.
- The benchmark was not reproduced.
- I did not search X/Twitter, videos or the author's blog.
- The docs pages have no publication date.
