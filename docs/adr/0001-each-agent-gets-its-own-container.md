# Each agent gets its own container

An agent works for a long time with little supervision, so a mistake or a hostile instruction could damage the user's machine. The extension therefore gives every agent its own container, holding its own clone of the repository, and what the agent's subagents do stays in that container too. This is part of the extension, not something the user sets up per role.

## Considered Options

- **A `launcher` field in the role, as in `pi-subagents`.** Dropped from v1. The rex server starts every pane, not the pi that asks for it, so a subagent started by a sandboxed pi runs outside the sandbox. Blocking access to rex prevents that, but then the pi can't start subagents at all.
- **One container for the whole rex session.** It worked in tests without changes to the extension. But the agents share one container and aren't protected from each other, and the user has to set it up and work inside it.

## Consequences

- The extension needs a container runtime on the user's machine.
- The repository is cloned, not mounted from the Mac. With a mounted checkout, podman's VM briefly hid files the Mac had just replaced, and a commit made at that moment lost the branch's history.
- Messages between an agent and its starter can't use a Unix socket if one end is in the container. Sockets don't cross into podman's VM on a Mac.
