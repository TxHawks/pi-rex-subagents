// One of the files `measure.sh` runs side by side: three real pis, a click, three messages, a kill.
import { after, before, test } from 'node:test'
import { openLab, sleep } from './lab.ts'

let lab: Awaited<ReturnType<typeof openLab>>
before(async () => {
  lab = await openLab()
})
after(() => lab.close())

test('a starter and two others', async () => {
  const starter = await lab.pi()
  const others = await Promise.all([lab.pi(), lab.pi()])
  await starter.click('CLICK-ME')
  await starter.happened('click')
  for (const pi of [starter, ...others]) {
    await pi.submit('hi')
    await pi.happened('settled')
  }
  process.kill(others[1]!.pid, 'SIGKILL')
  await sleep(1250) // as long as the 1 s crash check and the 0.25 s message check take together
})
