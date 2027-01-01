// PROTOTYPE, throwaway. Loaded into every test pi with `-e`: a scripted model, a line that can be
// clicked, and a log the test waits on.
import { appendFileSync } from 'node:fs'
import { fauxAssistantMessage, fauxProvider, fauxText } from '@earendil-works/pi-ai'

export default function (pi: any) {
  const log = (event: object) =>
    appendFileSync(
      process.env.LAB_LOG!,
      `${JSON.stringify({ pane: process.env.REX_BLOCK, pid: process.pid, ...event })}\n`,
    )
  const faux = fauxProvider({
    provider: 'faux',
    models: [{ id: 'faux-1', contextWindow: 200000 }],
  })
  const answer = (): any => {
    faux.appendResponses([answer])
    return fauxAssistantMessage([fauxText('hello from the script')])
  }
  faux.setResponses([answer])
  pi.registerProvider(faux.provider)

  pi.on('session_start', (_: any, ctx: any) => {
    ctx.ui.setWidget('card', () => ({
      render: () => ['CLICK-ME card'],
      handleMouse(event: any) {
        if (event.type === 'press') return { handled: true }
        if (event.type !== 'click') return undefined
        log({ type: 'click' })
        return { handled: true }
      },
      invalidate() {},
    }))
    log({ type: 'start', mode: ctx.mode })
  })
  pi.on('agent_settled', () => log({ type: 'settled' }))
}
