# Each agent gets its own container, for its tools only

**Status, 2026-12-30: postponed to a possible v2. Don't build from this.** Containers and sandboxing add a lot of complexity, and need more research first. In v1, agents and subagents run on the Mac with the user's own rights. See [Possible v2: run agents in containers](https://github.com/TxHawks/pi-rex-subagents/issues/17).

An agent works for a long time with little supervision, so a mistake or a hostile instruction could damage the user's machine. The extension therefore gives every agent its own container, holding its own clone of the repository, and what the agent's subagents do stays in that container too. This is part of the extension, not something the user sets up per role.

Only the tools run in the container: `bash`, `read`, `write`, `edit`, `grep`, `find`, `ls` and the user's `!` commands. Pi itself stays on the Mac, in a normal hidden pane. So status, peeks and subagents work through rex as they do without a container, and the model login never enters it.

## Considered Options

- **All of pi in the container.** It would stay contained even if our extension failed, and other extensions' tools would work inside. But an agent would have to ask the Mac to start its subagents, or start them where the user can't peek at them. The container would also need pi, Linux builds of its extensions and a model login that every command inside can read.
- **A `launcher` field in the role, as in `pi-subagents`.** Dropped from v1. The rex server starts every pane, not the pi that asks for it, so a subagent started by a sandboxed pi runs outside the sandbox. Blocking access to rex prevents that, but then the pi can't start subagents at all.
- **One container for the whole rex session.** It worked in tests without changes to the extension. But the agents share one container and aren't protected from each other, and the user has to set it up and work inside it.

## Consequences

- Our extension is what keeps an agent contained. A pi that runs without it uses its own tools on the Mac, so the extension must make sure that can't happen unnoticed. If the container can't start, the agent doesn't start either.
- Tools from other extensions would run on the Mac. Agents are refused them, except those the user lists as trusted.
- Subagents that the assistant starts itself have no container in v1. They work in the user's checkout, often on uncommitted changes, and their commands run on the Mac.
- The extension needs a container runtime on the user's machine.
- The repository is cloned, not mounted from the Mac. With a mounted checkout, podman's VM briefly hid files the Mac had just replaced, and a commit made at that moment lost the branch's history.
