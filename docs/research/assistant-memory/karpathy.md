# Karpathy on persistent LLM memory (researched 2027-01-01)

## Short answer

- Their proposal: the LLM writes and maintains a linked-Markdown wiki over immutable sources, steered by a schema file (AGENTS.md/CLAUDE.md), with ingest, query and lint. It is deliberately an abstract "idea file", designed for research and knowledge bases, not for coding-agent orchestration.
- Small scale needs no RAG: an `index.md` read first, then drill into pages.
- Staleness is handled by periodic LLM lint and superseding. I found nothing on commit-stamping, multiple writers, secrets or prompt injection.
- Separately, Karpathy wants explicit self-written lessons ("system prompt learning"), but general strategies, "not to store per-user random facts".
- Karpathy warns that memory features distract models: old one-off topics resurface "in perpetuity".
- Their evidence is personal experience. I found no measurements or later corrections from them. One third-party preregistered study is mixed: better cross-document synthesis, about 21x more tokens per query than RAG.

## Sources

- [G] [llm-wiki gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f), created 2026-04-04; the revisions page showed one revision
- [T1] [LLM Knowledge Bases post](https://x.com/karpathy/status/2039805659525644595), 2026-04-02 (read via [Thread Reader](https://threadreaderapp.com/thread/2039805659525644595.html))
- [T2] [System prompt learning post](https://x.com/karpathy/status/1921368644069765486), 2025-05-11
- [T3] [Memory distraction post](https://x.com/karpathy/status/2036836816654147718) and [reply](https://x.com/karpathy/status/2036841069636370467), 2026-03-25
- [T4] [Context engineering post](https://x.com/karpathy/status/1937902205765607626), 2025-06-25
- [D] [Dwarkesh interview](https://www.dwarkesh.com/p/andrej-karpathy) (date not shown in the text I fetched)

T2–T4 were read through the api.fxtwitter.com mirror.

## 1. What is worth remembering

- Synthesis and answers, not only raw material. [G]: "good answers can be filed back into the wiki as new pages."
- General lessons. [T2]: "It seems when I encounter this and that kind of a problem, I should try this and that kind of an approach/solution", and "not to store per-user random facts, but general/global problem solving knowledge and strategies."
- The split with AGENTS.md: there it holds the rules, not the knowledge. [G]: "The schema — a document (e.g. CLAUDE.md for Claude Code or AGENTS.md for Codex) that tells the LLM how the wiki is structured, what the conventions are, and what workflows to follow".
- Karpathy says nothing about issues, ADRs or commits.

## 2. Who writes it and when

- The LLM writes. [G]: "You never (or rarely) write the wiki yourself — the LLM writes and maintains all of it."
- When: on ingest of a source, and when a good answer is filed back. The human stays involved by preference, not requirement. [G]: "Personally I prefer to ingest sources one at a time and stay involved ... But you could also batch-ingest many sources at once with less supervision."
- For teams, [G] only suggests "Possibly with humans in the loop reviewing updates."
- [T2] imagines a review step that edits notes, and leaves it open: "how do the edits work?"

## 3. Who reads it and how it gets into context

- Index first. [G]: "the LLM reads the index first to find relevant pages, then drills into them. This works surprisingly well at moderate scale (~100 sources, ~hundreds of pages) and avoids the need for embedding-based RAG infrastructure."
- Search only later. [G]: "at small scale the index file is enough".
- Context discipline. [T4]: "Too much or too irrelevant and the LLM costs might go up and performance might come down."
- Nothing on whether worker agents read it.

## 4. Where it lives

- A directory of Markdown in git. [G]: "The wiki is just a git repo of markdown files. You get version history, branching, and collaboration for free."
- Their use is per research topic ([T1]: "personal knowledge bases for various topics of research interest"). Karpathy says nothing about in-repo versus outside.

## 5. How it stays correct

- Immutable sources are the truth. [G]: "the LLM reads from them but never modifies them. This is your source of truth."
- Supersede at write time: "noting where new data contradicts old claims".
- Lint. [G]: "Look for: contradictions between pages, stale claims that newer sources have superseded, orphan pages with no inbound links..."
- Dated log. [G]: "an append-only record of what happened and when". Dates or source counts in the index or frontmatter are optional.
- Inference: code changes under a memory without any new "source" being ingested, so their lint would not notice unless it checks claims against the code.

## 6. Evidence and failure modes

**Their reports (anecdote, not measurement)**
- [T1]: "mine on some recent research is ~100 articles and ~400K words" and "I thought I had to reach for fancy RAG, but the LLM has been pretty good about auto-maintaining index files".
- [G] argues maintenance is cheap: "the cost of maintenance is near zero." This is opinion; see the token figure below.

**Their warnings**
- [T3]: "how distracting memory seems to be for the models. A single question from 2 months ago about some topic can keep coming up as some kind of a deep interest of mine with undue mentions in perpetuity." Their guess at the cause, marked "(?)": models "develop a bias to use what is given".
- [D], about pretraining memory in weights, not memory files: "I'd love to have them have less memory so that they have to look things up". Applying this to wikis would be a stretch.
- [D] on the underlying gap: "when you boot them up and they have zero tokens in the window, they're always restarting from scratch".

**Measured, not by Karpathy**
- [Cochran, arXiv 2605.18490v3](https://arxiv.org/abs/2605.18490) (v1 2026-05-18, v3 2026-10-02): 24 papers, 13 questions, one model, LLM judges. "The wiki scored much better at connecting findings across papers", but "spent about 21 times more LLM tokens per query, so no break-even point exists." A better retrieval baseline recovered most of the synthesis gap. The wiki's earlier citation-support advantage did not hold after a correction. This is document Q&A, not coding memory.

**Related pattern** ([autoresearch program.md](https://github.com/karpathy/autoresearch/blob/master/program.md), undated in my fetch): the agent logs every experiment, including discards, to `results.tsv` with the commit hash, status and a short description. Inference: for a narrow loop, their agent memory is an append-only table, not a wiki.

## What this suggests for a minimal v1

All of this is my inference.

1. Build a small memory, not the full wiki pattern. There are no `raw/` sources to compile; the value is decisions, corrections and preferences surviving compaction.
2. Storage: a per-project directory of Markdown outside the repo, starting as one `MEMORY.md` of short entries. Split into index plus pages only when it grows. Keep user-wide preferences in the user AGENTS.md.
3. Each entry: date, who said it or where it was observed, and the commit or issue if it concerns code. Replace superseded entries rather than appending; use git if history matters.
4. Single writer: the assistant, when the user corrects or decides something. It shows the line it wrote. Nothing is saved merely because a topic came up (T3).
5. Reader: the assistant, loading it at conversation start and after compaction, under a hard size cap. Agents and subagents do not load it; the assistant puts only the relevant lines in the task text.
6. Routing: rules every pi needs go to AGENTS.md (propose, user approves); project decisions go to ADRs or issues; code history stays in commits. Memory holds the rest and points to those.
7. Lint only on request: contradictions, stale entries, references that no longer exist. No search, embeddings, log file or automatic end-of-session pass.

## Could not verify

- **Later corrections or results on the wiki:** none found in searches. That does not show none exist; I could not browse the full X timeline.
- **Their comments in the gist discussion:** none seen in the part of the page that loaded; older comments may be hidden.
- **Nitter mirrors** refused or showed a shutdown notice, and Thread Reader had no copy of T2–T4. The fxtwitter text is a third-party mirror of the posts.
- **Sequoia talk:** their [2026-04-30 page](https://karpathy.bearblog.dev/sequoia-ascent-2026/) points to the gist and says LLMs create wikis "for your organization or for you personally". Its summary and transcript are AI-generated (Karpathy says they read "ok without glaring mistakes"), and it adds no results on the wiki in the parts I read (the last 7,500 characters were not read).
- **Arxiv paper:** I read the abstract and the first part of the body, not the whole paper.
