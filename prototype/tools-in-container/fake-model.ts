// PROTOTYPE, throwaway. A scripted model for check.mjs, so real pis can be tested without tokens.
// "run NAME" makes it call the tools in $TOOLSPROTO_DIR/scripts/NAME.json, one inner list per turn.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from '@earendil-works/pi-ai'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

export default function (pi: ExtensionAPI) {
  const dir = process.env.TOOLSPROTO_DIR!
  const pane = (process.env.REX_BLOCK ?? 'none').replace('block:', '')
  const log = (event: object) =>
    appendFileSync(
      join(dir, 'log.jsonl'),
      `${JSON.stringify({ pane, at: Date.now(), ...event })}\n`,
    )

  const faux = fauxProvider({
    provider: 'faux',
    models: [{ id: 'faux-1', input: ['text', 'image'], contextWindow: 200000 }],
  })
  const answer = (context: any): any => {
    faux.appendResponses([answer])
    writeFileSync(join(dir, `prompt-${pane}.json`), JSON.stringify(context))
    const messages = context.messages.filter((message: any) => message.role !== 'system')
    const text = (message: any) =>
      typeof message.content === 'string'
        ? message.content
        : message.content.map((part: any) => part.text ?? '').join('')
    const last = messages.findLastIndex(
      (message: any) => message.role === 'user' && /^run \S+/.test(text(message)),
    )
    if (last < 0) return fauxAssistantMessage([fauxText('nothing to run')])
    const turn = messages.slice(last).filter((message: any) => message.role === 'assistant').length
    const calls = JSON.parse(
      readFileSync(join(dir, 'scripts', `${text(messages[last]).split(/\s+/)[1]}.json`), 'utf8'),
    )[turn]
    if (!calls) return fauxAssistantMessage([fauxText('finished')])
    return fauxAssistantMessage(
      calls.map(([name, args]: [string, any]) => fauxToolCall(name, args)),
      { stopReason: 'toolUse' },
    )
  }
  faux.setResponses([answer])
  pi.registerProvider(faux.provider)

  pi.on('session_start', (event, ctx) =>
    log({
      type: 'start',
      reason: event.reason,
      pid: process.pid,
      session: ctx.sessionManager.getSessionFile(),
      tools: pi.getActiveTools(),
    }),
  )
  pi.on('tool_execution_update', (event) =>
    log({ type: 'update', length: JSON.stringify(event.partialResult ?? '').length }),
  )
  pi.on('tool_execution_start', (event) => log({ type: 'call', tool: event.toolName }))
  pi.on('tool_execution_end', (event) =>
    log({
      type: 'result',
      tool: event.toolName,
      error: event.isError,
      content: event.result?.content,
      details: event.result?.details,
    }),
  )
  pi.on('agent_settled', (event: any) => log({ type: 'settled', aborted: event.aborted }))
}
