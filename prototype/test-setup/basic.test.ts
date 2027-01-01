import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { openLab, until } from './lab.ts'

let lab: Awaited<ReturnType<typeof openLab>>
before(async () => {
  lab = await openLab()
})
after(() => lab.close())

test('a real pi gets clicks and typed text', async () => {
  const pi = await lab.pi()
  await pi.click('CLICK-ME')
  await pi.happened('click')
  await pi.submit('hi')
  await pi.happened('settled')
  assert.match(await pi.screen(), /hello from the script/)
})

test('a hidden pane can be shown and hidden again', async () => {
  const pi = await lab.pi()
  const shown = async () => JSON.stringify(await lab.api('session.view')).includes(pi.id)
  assert.equal(await shown(), false)
  await lab.api('session.move_block', { block_id: pi.id, anchor_block_id: lab.firstPane, direction: 'horizontal' })
  assert.equal(await shown(), true)
  await lab.api('session.detach_block', { block_id: pi.id })
  assert.equal(await shown(), false)
})

test('a pane finds the stand-in for gh, and this rex server', async () => {
  const { block_id: id } = await lab.api('session.new_block', {
    flavor: 'com.superlogical.terminal.shell',
    options: {
      interactive: true,
      command: ['sh', '-c', 'gh; echo "server $REX_SERVER"; echo finished'],
      size: { columns: 120, rows: 40 },
      exit: { on_completion: false },
    },
  })
  const screen = () => lab.rex('capture', '-s', lab.session, '-b', id)
  await until('the command', async () => (await screen()).includes('finished'))
  assert.match(await screen(), /^stand-in$/m)
  assert.ok((await screen()).includes(`server ${lab.server}`))
})
