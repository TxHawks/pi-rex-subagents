// PROTOTYPE. With pi-claude-bridge, Claude Code replaces `@path` in a prompt with that file from
// the Mac, before the request is sent. An invisible character (U+2060, word joiner) after each `@`
// means it finds no such file. Only text sent as the user's is changed: the user's own messages,
// tasks and reports. Command output isn't affected by this, so it stays as it is.
const clean = (text: string) => text.replace(/@(?!⁠)/g, "@⁠");

export default function (pi: any) {
	pi.on("context", (event: any) => ({
		messages: event.messages.map((message: any) => {
			if (message.role === "assistant" || message.role === "toolResult") return message;
			if (typeof message.content === "string") return { ...message, content: clean(message.content) };
			if (!Array.isArray(message.content)) return message;
			const content = message.content.map((part: any) => (part.type === "text" ? { ...part, text: clean(part.text) } : part));
			return { ...message, content };
		}),
	}));
}
