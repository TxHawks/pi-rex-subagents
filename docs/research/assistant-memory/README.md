# Should the assistant get a memory that outlives its pi session?

For [#26](https://github.com/TxHawks/pi-right-hand/issues/26). Researched 2027-01-01 by eight subagents, one file each. This page sums them up.

## Short answer

- **None of the eight suggests building a wiki for v1.** Six suggest at most one short notes file per project, read only by the assistant. Two suggest building nothing: [lauren-tan](lauren-tan.md) and [pi-packages](pi-packages.md). These suggestions are the subagents' inferences, not statements by the people they read about.
- **All put the same things elsewhere first:** rules in `AGENTS.md`, decisions in issues or ADRs, and whatever can be enforced in lint rules, types and tests.
- **Nobody has measured memory for an assistant that only hands out work.** The evidence below is about agents that write code.
- **The one wiki made for such an assistant is in `ea`.** No report was found on whether it worked there.

## Evidence

Checked against the source after the subagents reported. For the papers, that means the abstract.

| Source | Finding |
|---|---|
| [GitHub Copilot, 2026](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/) | For: 90% of pull requests merged with memories, 83% without. GitHub's own A/B test, of facts about code that are checked against the code before use |
| [VibeMemBench, 2026-09](https://arxiv.org/abs/2609.23570) | Against: 11 of 12 combinations of model and memory system did no better than having no memory. Injecting history known to be useful did help |
| [MemDev-Bench, 2026-10](https://arxiv.org/abs/2610.27524) | Mixed: memory helps locate and edit code, but also causes failures, mainly because agents reuse it without checking that it applies |
| [Context files, 2026-02](https://arxiv.org/abs/2602.11988) | `AGENTS.md` files generally don't improve success and raise cost by over 20%, but instructions in them are followed |
| [Stale instructions, 2026-11](https://arxiv.org/abs/2611.09802) | Agents follow outdated guidance, and none of them corrected the file |

## What the named people say now

- **Andrej Karpathy** proposed the LLM-maintained wiki for research material, and warns that memory distracts models ([post](https://x.com/karpathy/status/2036836816654147718)).
- **Lauren Tan** published a Markdown memory early in 2026. By October their position was "your codebase is memory" ([post](https://x.com/poteto/status/2109699980248408574)).
- **Matt Pocock** wrote `ea`'s wiki, but has "a deep distrust" of "automatically created memories" ([post](https://x.com/mattpocockuk/status/2066612676520779867)).
- **Addy Osmani** moved from agents writing down what they learn to agents proposing it and a human approving ([osmani](osmani.md)).

## Files

[karpathy](karpathy.md), [osmani](osmani.md), [lauren-tan](lauren-tan.md), [ea-skill](ea-skill.md), [handoff-skill](handoff-skill.md), [agent-native](agent-native.md), [general](general.md), [pi-packages](pi-packages.md). Each ends with what it could not verify. No pi package was installed or tested.
