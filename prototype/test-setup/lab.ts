// PROTOTYPE, throwaway. A rex server of its own, with real pis in hidden panes.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const MODEL = fileURLToPath(new URL('./scripted-model.ts', import.meta.url))
const PI = process.env.PI_CLI
if (!PI) throw new Error("Set PI_CLI to pi's dist/bundle/cli.js")

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function until<T>(what: string, find: () => T | Promise<T>) {
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(25)) {
    const found = await find()
    if (found) return found
  }
  throw new Error(`Timed out waiting for ${what}`)
}

export async function openLab() {
  // Short, because socket paths are limited to 104 bytes on macOS.
  const dir = realpathSync(mkdtempSync('/tmp/rhlab-'))
  for (const name of ['home', 'run', 'state', 'tmp', 'agent', 'cwd', 'bin']) mkdirSync(`${dir}/${name}`)
  writeFileSync(`${dir}/init.lua`, '')
  writeFileSync(`${dir}/log`, '')
  writeFileSync(`${dir}/agent/settings.json`, JSON.stringify({ quietStartup: true }))

  // Built from nothing, so no REX_* variable of the user's gets in. With this HOME and REX_RUNTIME_DIR,
  // a `rex` that isn't told which server to use fails instead of finding the user's.
  const server = `unix://${dir}/rex.sock`
  const env = {
    HOME: `${dir}/home`,
    SHELL: '/bin/sh',
    TERM: 'xterm-256color',
    LANG: 'C.UTF-8',
    TMPDIR: `${dir}/tmp`,
    PATH: `${dir}/bin:${process.env.PATH}`,
    REX_RUNTIME_DIR: `${dir}/run`,
    REX_AUTOSTART: '0',
    PI_CODING_AGENT_DIR: `${dir}/agent`,
    PI_OFFLINE: '1',
    LAB_LOG: `${dir}/log`,
  }
  // A stand-in for `gh`. On macOS a pane's shell puts the system's folders first in PATH again, so the
  // real `gh` would win. So this is in the file that shell reads last. On macOS rex starts the user's login
  // shell from the system settings, and `SHELL` changes nothing.
  writeFileSync(`${dir}/bin/gh`, '#!/bin/sh\necho stand-in\n', { mode: 0o755 })
  for (const name of ['.profile', '.zlogin'])
    writeFileSync(`${dir}/home/${name}`, `PATH="${dir}/bin:$PATH"\n`)

  const rexServer = spawn(
    'rex',
    ['server', 'run', '--listen', server, '--state-dir', `${dir}/state`, '--config', `${dir}/init.lua`],
    // Panes inherit REX_SERVER from here. Rex itself doesn't set it for a server with its own `--listen`.
    { env: { ...env, REX_SERVER: server }, stdio: 'ignore' },
  )
  const rex = async (...args: string[]) => (await run('rex', ['-S', server, ...args], { env })).stdout
  await until('rex', () => existsSync(`${dir}/rex.sock`))
  const session: string = JSON.parse(await rex('new', 'lab', '--json')).session_id
  const api = async (method: string, args: object = {}) =>
    JSON.parse(await rex('api', 'call', '-s', session, method, JSON.stringify(args)))
  const firstPane: string = (await api('session.list_blocks')).blocks[0].block_id
  const log = (): any[] =>
    readFileSync(`${dir}/log`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))

  /** Starts a pi in a hidden pane, the way the extension will. */
  async function pi() {
    const command = [
      ...['env', '-u', 'OSC7577_TOKEN'],
      ...[process.execPath, PI!, '--no-approve', '--model', 'faux/faux-1', '-e', MODEL],
    ]
    const { block_id: id } = await api('session.new_block', {
      flavor: 'com.superlogical.terminal.shell',
      options: {
        interactive: true,
        command,
        cwd: `${dir}/cwd`,
        size: { columns: 120, rows: 40 },
        exit: { on_completion: false },
      },
    })
    const screen = () => rex('capture', '-s', session, '-b', id)
    const happened = (type: string) =>
      until(type, () => log().find((event) => event.pane === id && event.type === type))
    const { pid } = await happened('start')
    await until('the first screen', async () => (await screen()).includes('CLICK-ME'))
    return {
      id: id as string,
      pid: pid as number,
      screen,
      happened,
      submit: (text: string) => rex('send', '-s', session, '-b', id, '--submit', text),
      /** Clicks the first place where `text` is on the screen. */
      async click(text: string) {
        const lines = (await screen()).split('\n')
        const row = lines.findIndex((line) => line.includes(text))
        const at = `${lines[row]!.indexOf(text) + 1};${row + 1}`
        await rex('send', '-s', session, '-b', id, `\x1b[<0;${at}M\x1b[<0;${at}m`)
      },
    }
  }

  async function close() {
    rexServer.kill()
    await new Promise((resolve) => rexServer.once('exit', resolve))
    for (const { pid } of log()) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // It is gone already.
      }
    }
    rmSync(dir, { recursive: true, force: true })
  }

  return { api, rex, pi, session, server, firstPane, close }
}
