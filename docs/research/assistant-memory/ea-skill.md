# The `ea` skill's "Remember" section: history and evidence (read 2027-01-01)

## Short answer

- The wiki arrived 2026-10-19 ([#1304](https://github.com/mattpocock/skills/pull/1304)) because Pocock asked for it. It changed little afterwards.
- I found **no report from them that this skill's wiki worked**, and no test of it. Their positive wiki reports are about a separate personal business wiki.
- Pocock distrusts automatic memory (June and July 2026), yet `ea` writes its wiki without asking. I found no post reconciling the two.
- Pocock keeps always-loaded files tiny; code and config are their own source of truth.
- A draft ([#1622](https://github.com/mattpocock/skills/pull/1622), 2026-12-17) moves decisions out of the wiki into issues.

## 1. What to remember, and what goes elsewhere

**History**

- 10-19 [#1304](https://github.com/mattpocock/skills/pull/1304): wiki added, "based on Karpathy's gist but without `log.md`". "A fixed wiki location" left out.
- 10-31 [#1363](https://github.com/mattpocock/skills/pull/1363): shared wiki first. Before: "chief-of-staff starts a wiki of its own even when the user already keeps a shared one."
- 11-24 [#1473](https://github.com/mattpocock/skills/pull/1473): section renamed Wiki → Remember; "Query now also before briefing a subagent; Lint delegated, no longer \"suggest as a schedule\"".
- 12-15 [#1612](https://github.com/mattpocock/skills/pull/1612): renamed `ea`; Remember unchanged.
- 12-17 [#1622](https://github.com/mattpocock/skills/pull/1622), draft, "Not yet used for real": "one issue per decision". In the [branch's `ea`](https://github.com/mattpocock/skills/blob/decisions-trial/skills/in-progress/ea/SKILL.md): "A wiki page cites the record and doesn't restate it."

**AGENTS.md**

- [AGENTS.md guide](https://www.aihero.dev/a-complete-guide-to-agents-md) (updated 2026-01-18): "the ideal `AGENTS.md` file should be as small as possible."
- [Never Run /init](https://www.aihero.dev/never-run-claude-init) (2026-02-24, updated 12-21): "only include what is both **undiscoverable** and **globally relevant**."
- [Dictionary: AGENTS.md](https://github.com/mattpocock/dictionary-of-ai-coding/blob/main/dictionary/AGENTS.md.md) (undated): "When you've corrected the agent for the same thing twice, that correction is a candidate line for AGENTS.md."

**Related skills**

- [`writing-for-agents`](https://github.com/mattpocock/skills/blob/main/skills/productivity/writing-for-agents/SKILL.md): "Cache what the agent cannot find by looking: the unwritten convention, the reason behind a choice, the gotcha no config confesses."
- [`domain-modeling`](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md): an ADR only if hard to reverse, surprising without context, and a real trade-off.
- [`retro` docs](https://github.com/mattpocock/skills/blob/main/docs/engineering/retro.md): "`retro` is not a memory system. It does not store what happened. It changes the environment so the mistake cannot happen again."

## 2. Who writes, and when

- [`ea`](https://github.com/mattpocock/skills/blob/main/skills/in-progress/ea/SKILL.md): the assistant ingests as it learns, asking only for a location when no shared wiki exists.
- [Tweet, 2026-06-15](https://x.com/mattpocockuk/status/2066612676520779867): "I have a deep distrust of almost any 'self-improvement' loop in coding agents / I.e. automatically created memories, CLAUDE.md suggestions applied after every session" … "It makes the agent impossible to steer."
- [Video "Kill your MEMORY.md", 2026-07-17](https://www.youtube.com/watch?v=A0scuiiGBC4) (extracted transcript): "if you have something at a preference that you want to be expressed, then you should do it. Just like, you know, edit your claw.md or make a little doc in your repo or something."

## 3. Who reads it

- `ea`: "Before a decision, and before briefing a subagent, read `index.md` and the pages it points to." Subagents get pointers to pages.
- [Cookout #1194](https://github.com/mattpocock/cookout/issues/1194) (2026-12-10), Pocock quoted: "workers that are brought in should also be chiefs of staff." The resulting [cookout skill](https://github.com/mattpocock/cookout/blob/main/skills/cookout/SKILL.md) squeezes Remember into one bullet, for every agent.
- [Dictionary: Memory system](https://github.com/mattpocock/dictionary-of-ai-coding/blob/main/dictionary/Memory%20system.md) (undated): "most systems load a one-line index and leave the bodies behind [context pointers]".

## 4. Where it lives

- `ea`: an existing shared wiki, else a location agreed with the user.
- [Tweet, 2026-10-19](https://x.com/mattpocockuk/status/2112131671097020895): "Relying on a vendor for memory feels like a recipe for lock-in."

## 5. Staying correct

- [#1304](https://github.com/mattpocock/skills/pull/1304) states the rule: "the wiki is written as a historical document with dates, never as an up-to-date description."
- [Memory system entry](https://github.com/mattpocock/dictionary-of-ai-coding/blob/main/dictionary/Memory%20system.md): "they drift: a fact recorded in March is loaded with equal confidence in June" … "A memory system needs pruning".
- `writing-for-agents`: "Without a pruning discipline the default fate is **sediment**".
- A request for scripted lint ([#1372](https://github.com/mattpocock/skills/issues/1372)) was closed 11-25. The AI-generated triage reply on their account: "I only change skills in response to a failure seen in a real session".

## 6. Does it help?

**Their reports (opinion, not measurement)**

- The skill: [2026-10-06](https://nitter.rdrama.net/mattpocockuk/status/2107528718121869448) (search-extracted mirror text): "What is REALLY nice is having a single point of contact for an entire project". Same thread: it "will likely turn the agent into a slop cannon in most cases" (about making it a strategic thinker). This predates the wiki.
- [2026-10-11](https://x.com/mattpocockuk/status/2109314001704194090): praises its verification; no mention of the wiki.
- [2026-11-03](https://x.com/mattpocockuk/status/2117571010660581804): "Each agent builds up a wiki over time so I can drop the conversation history". It is a self-reply minutes after [a setup Pocock was "Thinking about trialling"](https://x.com/mattpocockuk/status/2117570433134313951), so I read it as intention, not result (inference).
- Personal wiki, not this skill: [2026-07-09](https://x.com/mattpocockuk/status/2075315723631497705) "it's going extremely well"; [10-19](https://x.com/mattpocockuk/status/2112131671097020895) "has become critical infrastructure for my business".
- Knowledge work: [2026-09-09](https://x.com/mattpocockuk/status/2097638166232457451): one LLM wiki per deliverable, plus a night-time lint; "Work in progress, but I like it."
- [2027-01-01 leave summary](https://www.techtwitter.com/twitter-trending) (aggregator copy): mentions the rename and decision reviews, not the wiki.

**Failure modes Pocock names**

- [LinkedIn, 2026-11-02](https://www.linkedin.com/posts/mapocock_if-you-give-me-a-drawer-i-will-eventually-activity-7523068922133123073-FD_9): "If you give an agent a markdown file, it will eventually fill it with: - unnecessary implementation details - session-specific observations - stale docs"
- June tweet: agents over-index on memories, even good ones.

**Tests**

- #1304: "This is a prose-only change to a skill, so there's no test run."
- #1612 measured delegation only (3 runs per task), not memory.

**Measured, about context files rather than wikis**

- [Gloaguen et al.](https://arxiv.org/abs/2602.11988) (v1 2026-02-12, v3 09-29; cited by Pocock's /init article): "providing context files does not generally improve task success rates, while increasing inference cost by over 20% on average." Also: "instructions in the context files are well followed".

## What this suggests for a minimal v1 (my inference)

1. No wiki, index, ingest or lint yet. Nothing found shows they pay off.
2. Route first: decisions to issues/ADRs; mechanical rules to checks; repo-wide, undiscoverable rules to AGENTS.md.
3. For what is left (user preferences, corrections, cross-task decisions with no issue): one short Markdown file per project, outside the repo.
4. The assistant proposes each entry and the user approves it. This departs from `ea`, following the June and July warnings.
5. Each entry: date, source, commit if about code. Delete or mark superseded; cap the file's size.
6. The assistant loads it at session start and after compaction. Workers don't load it; the brief states the relevant lines.
7. Add pages and an index only when real sessions show the file is too big or misses things.

## Could not verify

- Any statement that the `ea`/chief-of-staff wiki itself worked or failed in use. Absence in my searches is not proof.
- A 2026-11-19 reply "Your codebase is your memory" appears only in an [aggregator](https://ai-roundup.rinti.se/issues/2026-11-19-gemini-4-neon-anthropic-ipo-meta-conductor-codex-sandbox-nginx-rce.html); I did not reach the post.
- X posts not marked otherwise were read through the api.fxtwitter.com mirror. Nitter mirrors mostly failed; replies and threads are incomplete.
- The LinkedIn date comes from search metadata.
- I found nothing from them on secrets, prompt injection or conflicting writers for this wiki. The 09-09 post has parallel threads writing one wiki, with no conflict handling described.
- GitHub Discussions and issue comments were not exhaustively read.
