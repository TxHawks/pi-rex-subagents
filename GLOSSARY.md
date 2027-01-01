# pi-right-hand

A pi extension that lets the pi a user talks to run other pis inside rex, and keep track of them.

## Language

### Who does the work

**Assistant**:
The pi the user talks to in assistant mode. It hands out work instead of doing it, and is the only one that can start an **Agent**. Outside assistant mode, the pi the user talks to has no name of its own.
_Avoid_: Parent, supervisor, orchestrator, main agent

**Agent**:
A pi that owns a piece of work. It is named after that work and stays until it is closed.
_Avoid_: Subagent, worker, child

**Subagent**:
A pi that does one job for its **Starter**, returns the result and closes.
_Avoid_: Agent, child, task

**Starter**:
The pi that started a given **Agent** or **Subagent**, and the only one it sends a **Report** to.
_Avoid_: Parent, supervisor, caller

**Role**:
A Markdown file whose frontmatter and prompt define how an **Agent** or **Subagent** behaves. Optional for both.
_Avoid_: Agent file, agent definition, agent type

**Crash**:
An **Agent** or **Subagent** stopping unexpectedly in the middle of its work. One that stops while idle, done or waiting for an answer hasn't crashed.
_Avoid_: Exit, failure

### How they communicate

**Report**:
A message from an **Agent** or **Subagent** to its **Starter**. Its kind is `status`, `question` or `done`.
_Avoid_: Result, notification, handoff

**Details**:
Longer material attached to a **Report** as a file. The **Starter** receives only its path.
_Avoid_: Artifact, output, attachment

**Queue**:
An ordered list of items waiting for the user. The pi the user talks to has one, and an **Agent** can have its own.
_Avoid_: Inbox, todo list, backlog

**Alert**:
A line above the items in a **Queue**, shown while an **Agent** needs the user. It goes away by itself.
_Avoid_: Notification, warning, system item

### What the assistant remembers

**Memory**:
An **Assistant**'s **Notes**, together with the earlier conversations it can have searched. Off unless the user turns it on.
_Avoid_: Wiki, knowledge base, history

**Note**:
One line an **Assistant** keeps about something the user wants, decided or corrected that matters beyond the current work.
_Avoid_: Memory, fact, learning

### What the user sees

**Card**:
The line that shows one **Agent** or **Subagent** and its current state, displayed by its **Starter**.
_Avoid_: Widget, tile, box, row

**Peek**:
An **Agent** or **Subagent** temporarily shown to the user by its **Starter**. Otherwise it runs hidden.
_Avoid_: Open, attach, split

**Activity panel**:
The overlay in which the pi the user talks to, or an **Agent**, shows its own tool calls while it works, in place of showing them in the chat.
_Avoid_: Overlay, tool log

### Sessions

**Pi session**:
A pi conversation saved on disk. Never shortened to "session".
_Avoid_: Session, transcript

**Rex session**:
A rex workspace that holds tabs and panes. Never shortened to "session".
_Avoid_: Session, workspace
