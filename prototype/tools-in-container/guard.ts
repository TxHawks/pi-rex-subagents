// PROTOTYPE, throwaway. Loaded next to extension.ts. If that one breaks on /reload, pi would go on with its
// own tools, on the Mac. This one then still blocks them.

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

export default function (pi: ExtensionAPI) {
  pi.registerFlag('guarded', {
    type: 'string',
    description: 'The only extension whose tools may run',
  })
  const missing = () =>
    !pi
      .getAllTools()
      .some((tool) => tool.name === 'bash' && tool.sourceInfo.path === pi.getFlag('guarded'))
  pi.on('tool_call', () =>
    missing() ? { block: true, reason: "The container extension isn't loaded." } : undefined,
  )
  pi.on('user_bash', () => {
    if (missing()) throw new Error("The container extension isn't loaded.")
  })
}
