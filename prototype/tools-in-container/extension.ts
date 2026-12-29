// PROTOTYPE, throwaway. Pi stays on the Mac, its file and shell tools run in a podman container.
// Findings are in NOTES.md, `node check.mjs` runs everything. Not the start of the real extension.
//
//   pi -e extension.ts --container <name> [--share <Mac path>,<Mac path>]
//
// Nothing in this file falls back to the Mac: without a container every tool throws. But if pi doesn't load
// this file, its own tools do run on the Mac. guard.ts covers a /reload after this file broke.

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type BashOperations,
  createBashToolDefinition,
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ExtensionAPI,
  type ExtensionContext,
  truncateHead,
  truncateLine,
} from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'

const SELF = fileURLToPath(import.meta.url)
const WORKSPACE = '/workspace'
const GUEST_HOME = '/root'
const MAX_FILE_BYTES = 64 * 1024 * 1024
// Variables of pi's own bash tool that mean something in the container. Nothing else is passed in.
const PASSED_ENV = ['PI_SESSION_ID', 'PI_PROVIDER', 'PI_MODEL', 'PI_REASONING_LEVEL']

// `podman exec` leaves its process running when its client goes away. So the command lives exactly as
// long as its stdin: when pi aborts, times out or dies, stdin closes and the whole group is killed.
const RUN_WHILE_STDIN_OPEN = `
exec 3<&0
setsid bash -c "$1" 3<&- </dev/null & pid=$!
stop() { kill -9 -- "-$pid"; }
trap stop TERM HUP INT
{ cat <&3 >/dev/null; stop; } >/dev/null 2>&1 & watcher=$!
{ wait "$pid"; } 2>/dev/null; code=$?
kill "$watcher" 2>/dev/null
exit "$code"`

type ExecOptions = {
  onData?: (data: Buffer) => void
  signal?: AbortSignal
  timeout?: number
  env?: NodeJS.ProcessEnv
}

const bashOps = (container: string): BashOperations => ({
  exec: (command, _macCwd, { onData, signal, timeout, env }: ExecOptions) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new Error('aborted'))
      const vars = PASSED_ENV.flatMap((name) => (env?.[name] ? ['-e', `${name}=${env[name]}`] : []))
      const child = spawn(
        'podman',
        [
          'exec',
          '-i',
          '-w',
          WORKSPACE,
          ...vars,
          container,
          'bash',
          '-c',
          RUN_WHILE_STDIN_OPEN,
          'bash',
          command,
        ],
        // Detached, so that closing the pane doesn't signal the client before its stdin has closed.
        { stdio: ['pipe', 'pipe', 'pipe'], detached: true },
      )
      let lastError = ''
      let timedOut = false
      let forceKill: NodeJS.Timeout | undefined
      const stop = () => {
        child.stdin.end()
        forceKill ??= setTimeout(() => child.kill('SIGKILL'), 3000) // podman itself may hang
      }
      const timer = timeout
        ? setTimeout(() => ((timedOut = true), stop()), timeout * 1000)
        : undefined
      signal?.addEventListener('abort', stop, { once: true })
      child.stdin.on('error', () => {})
      child.stdout.on('data', (data) => onData?.(data))
      child.stderr.on('data', (data) => ((lastError = String(data)), onData?.(data)))
      child.on('error', (error) => reject(new Error(`Can't run podman: ${error.message}`)))
      child.on('close', (exitCode) => {
        clearTimeout(timer)
        clearTimeout(forceKill)
        signal?.removeEventListener('abort', stop)
        if (signal?.aborted) reject(new Error('aborted'))
        else if (timedOut) reject(new Error(`timeout:${timeout}`))
        else if (exitCode === 125)
          reject(new Error(`The container is not available. ${lastError.trim()}`))
        else resolve({ exitCode })
      })
    }),
})

/** Runs a short script in the container. File names are arguments, so they need no quoting. */
function script(
  container: string,
  code: string,
  args: string[],
  input?: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'podman',
      ['exec', '-i', '-w', WORKSPACE, container, 'bash', '-c', code, 'bash', ...args],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        signal,
      },
    )
    const out: Buffer[] = []
    let size = 0
    let errors = ''
    child.stdin.on('error', () => {})
    child.stdin.end(input ?? '')
    child.stdout.on('data', (data: Buffer) => {
      size += data.length
      if (size <= MAX_FILE_BYTES) out.push(data)
      else child.kill('SIGKILL')
    })
    child.stderr.on('data', (data) => (errors += data))
    child.on('error', (error) => reject(signal?.aborted ? new Error('Operation aborted') : error))
    child.on('close', (code) => {
      if (size > MAX_FILE_BYTES) reject(new Error('More than 64 MiB of output'))
      else if (code === 0) resolve(Buffer.concat(out))
      else if (code === 44)
        reject(
          Object.assign(new Error(`ENOENT: no such file or directory, '${args[0]}'`), {
            code: 'ENOENT',
          }),
        )
      else reject(new Error(errors.trim() || `exit code ${code}`))
    })
  })
}

const readFile = (container: string, path: string) =>
  script(container, `[ -e "$1" ] || [ -L "$1" ] || exit 44; exec cat -- "$1"`, [path])
/** `edit` passes what it read. Pi's own lock only covers one pi, and here a read and a write are 80 ms apart. */
const writeFile = async (container: string, path: string, content: string, expected?: Buffer) => {
  const hash = expected ? createHash('sha256').update(expected).digest('hex') : ''
  await script(
    container,
    `exec 9>>/tmp/.toolsproto-lock; flock 9; mkdir -p -- "$(dirname -- "$1")" || exit
     [ -z "$2" ] || [ "$(sha256sum < "$1")" = "$2  -" ] || { echo "$1 has changed since it was read. Try again." >&2; exit 1; }
     exec cat > "$1"`,
    [path, hash],
    content,
  )
}

function imageType(data: Buffer): string | null {
  const start = data.toString('latin1', 0, 12)
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (start.startsWith('GIF8')) return 'image/gif'
  return start.startsWith('RIFF') && start.endsWith('WEBP') ? 'image/webp' : null
}

/** One `podman exec` for each `read`, two for each `edit`: `access` already fetches the file. */
function fileOps(container: string) {
  let fetched: Buffer | undefined
  return {
    access: async (path: string) => void (fetched = await readFile(container, path)),
    readFile: async () => fetched!,
    detectImageMimeType: async () => imageType(fetched!),
    writeFile: (path: string, content: string) => writeFile(container, path, content, fetched),
    mkdir: async () => {}, // done by writeFile
  }
}

function lsOps(container: string) {
  const entries = new Map<string, boolean>() // path -> is a folder
  let names: string[] = []
  return {
    exists: async (path: string) => {
      const listing = await script(
        container,
        `[ -e "$1" ] || exit 44; [ -d "$1" ] || { printf f; exit; }; printf 'd\\0'; cd -- "$1" || exit 1; shopt -s dotglob nullglob
         for f in *; do [ -d "$f" ] && printf 'd%s\\0' "$f"; [ -d "$f" ] || printf 'f%s\\0' "$f"; done`,
        [path],
      ).catch((error) => {
        if (error.code === 'ENOENT') return undefined
        throw error
      })
      if (!listing) return false
      const [self, ...children] = listing.toString().split('\0')
      entries.set(path, self === 'd')
      names = children.filter(Boolean).map((child) => {
        entries.set(join(path, child.slice(1)), child[0] === 'd')
        return child.slice(1)
      })
      return true
    },
    stat: async (path: string) => ({ isDirectory: () => entries.get(path) === true }),
    readdir: async () => names,
  }
}

const findOps = (container: string) => ({
  exists: () => true, // fd reports a missing folder itself
  glob: async (pattern: string, cwd: string, { limit }: { limit: number }) => {
    const clean = pattern.replace(/^(\.\/)+/, '')
    const byPath = clean.includes('/') ? ['--full-path', `${cwd}/${clean}`] : [clean]
    const out = await script(
      container,
      `cd -- "$1" || exit; shift; limit=$1; shift
       exec fd --color=never --hidden --absolute-path --print0 --glob --max-results "$limit" "$@"`,
      [cwd, String(limit), ...byPath],
    )
    return out.toString().split('\0').filter(Boolean)
  },
})

type GrepParams = {
  pattern: string
  path?: string
  glob?: string
  ignoreCase?: boolean
  literal?: boolean
  context?: number
  limit?: number
}
/** Pi's grep always starts the Mac's own `rg`, whatever operations it gets, so it is replaced as a whole. */
async function grep(container: string, params: GrepParams, signal?: AbortSignal) {
  const flags = ['--json', '--hidden', '--no-config', '-C', String(params.context ?? 0)]
  if (params.ignoreCase) flags.push('--ignore-case')
  if (params.literal) flags.push('--fixed-strings')
  if (params.glob) flags.push('--glob', params.glob.replace(/^(!?)(\.\/)+/, '$1'))
  const out = await script(
    container,
    `if [ -d "$1" ]; then cd -- "$1"; target=.; else target=$1; fi; shift
     rg "$@" "$target"; code=$?; [ $code -le 1 ]`,
    [params.path || '.', ...flags, '--', params.pattern],
    undefined,
    signal,
  )
  const limit = Math.max(1, params.limit ?? 100)
  const lines: string[] = []
  let matches = 0
  for (const line of out.toString().split('\n')) {
    const event = line ? JSON.parse(line) : undefined
    if (event?.type !== 'match' && event?.type !== 'context') continue
    if (event.type === 'match' && ++matches > limit) break
    const mark = event.type === 'match' ? ':' : '-'
    const file = (event.data.path.text ?? '(name is not UTF-8)').replace(/^\.\//, '')
    const text = truncateLine((event.data.lines.text ?? '(binary)').replace(/\r?\n$/, '')).text
    lines.push(`${file}${mark}${event.data.line_number}${mark} ${text}`)
  }
  const shown = truncateHead(lines.join('\n'), { maxLines: Number.MAX_SAFE_INTEGER })
  const notice =
    matches > limit
      ? `\n\n[${limit} matches limit reached]`
      : shown.truncated
        ? '\n\n[50KB limit reached]'
        : ''
  return {
    content: [{ type: 'text' as const, text: (shown.content || 'No matches found') + notice }],
    details: undefined,
  }
}

/** Copies files from the Mac into the container, at the same path. Pi decides what, never the model. */
function copyIn(container: string, paths: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const tar = spawn('tar', ['-chf', '-', '-C', '/', ...paths.map((path) => path.slice(1))], {
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH, COPYFILE_DISABLE: '1' },
    })
    const untar = spawn('podman', ['exec', '-i', container, 'tar', '-xf', '-', '-C', '/'], {
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    tar.on('error', reject)
    untar.on('error', reject)
    untar.stdin.on('error', () => {})
    tar.stdout.pipe(untar.stdin)
    untar.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`Copying into the container failed (${code})`)),
    )
  })
}

/** The clone's AGENTS.md and skills, as text for the prompt. Its .pi/ settings, extensions and MCP servers never leave the container. */
async function projectFiles(container: string) {
  const out = await script(
    container,
    `for f in AGENTS.md .agents/skills/*/SKILL.md .pi/skills/*/SKILL.md; do [ -f "$f" ] && printf '%s\\0%s\\0' "$PWD/$f" "$(head -c 50000 "$f")"; done; true`,
    [],
  )
  const parts = out.toString().split('\0')
  const files = []
  for (let i = 0; i + 1 < parts.length; i += 2)
    files.push({ path: parts[i], content: parts[i + 1] })
  const field = (text: string, name: string) =>
    text.match(new RegExp(`^${name}: *(.+)$`, 'm'))?.[1] ?? ''
  return {
    context: files.filter((file) => file.path.endsWith('AGENTS.md')),
    skills: files
      .filter((file) => file.path.endsWith('SKILL.md'))
      .map((file) => ({
        name: field(file.content, 'name'),
        description: field(file.content, 'description'),
        filePath: file.path,
        baseDir: file.path.replace(/\/SKILL\.md$/, ''),
        disableModelInvocation: false,
      })),
  }
}

export default function (pi: ExtensionAPI) {
  pi.registerFlag('container', { type: 'string', description: 'Podman container for the tools' })
  pi.registerFlag('share', {
    type: 'string',
    description: 'Mac files to copy into the container, separated by commas',
  })
  pi.registerFlag('depth', { type: 'string', description: 'How many starters are above this pi' })

  let bound: string | undefined
  let project: Awaited<ReturnType<typeof projectFiles>> | undefined
  const container = () => {
    if (!bound)
      throw new Error('This pi session has no container, and its tools never run on the Mac.')
    return bound
  }

  // --- The seven tools ---
  const inGuest = (ctx: ExtensionContext) => Object.create(ctx, { cwd: { value: WORKSPACE } })
  // Pi would expand ~ to the Mac's home folder.
  const guestPath = (params: any) =>
    typeof params.path === 'string'
      ? { ...params, path: params.path.replace(/^~(?=\/|$)/, GUEST_HOME) }
      : params
  const move = (
    create: (cwd: string, options?: any) => any,
    ops: (container: string) => object,
  ) => {
    const base = create(WORKSPACE)
    const tool = {
      ...base,
      // Pi leaves these three off unless asked. Registering a tool would turn it on.
      ...(['ls', 'find', 'grep'].includes(base.name) ? { defaultActive: false } : {}),
      execute: async (id: string, params: any, signal: any, onUpdate: any, ctx: any) => {
        const target = container()
        if (base.name === 'grep') return grep(target, guestPath(params), signal)
        const result = await create(WORKSPACE, { operations: ops(target) }).execute(
          id,
          guestPath(params),
          signal,
          onUpdate,
          inGuest(ctx),
        )
        // Pi saves long output on the Mac and tells the model that path. Make the path work.
        const saved = result.details?.fullOutputPath
        if (saved) await copyIn(target, [saved]).catch(() => {})
        return result
      },
    }
    if (base.name === 'edit') {
      // The normal preview reads the file at this path on the Mac. Show the diff from the result only.
      tool.renderCall = (args: any, theme: any, context: any) =>
        base.renderCall({ path: args?.path }, theme, context)
      tool.renderResult = (result: any, options: any, theme: any, context: any) =>
        base.renderResult(result, options, theme, {
          ...context,
          args: { path: context.args?.path },
        })
    }
    pi.registerTool(tool)
  }
  move(createBashToolDefinition, bashOps)
  move(createReadToolDefinition, fileOps)
  move(createWriteToolDefinition, fileOps)
  move(createEditToolDefinition, fileOps)
  move(createLsToolDefinition, lsOps)
  move(createFindToolDefinition, findOps)
  move(createGrepToolDefinition, () => ({}))
  pi.on('user_bash', () => ({ operations: bashOps(container()) }))

  // --- Everything else is refused, also when registered later or called from codemode ---
  const known = new Set(['bash', 'read', 'write', 'edit', 'ls', 'find', 'grep', 'subagent'])
  pi.on('tool_call', (event) => {
    const source = pi.getAllTools().find((tool) => tool.name === event.toolName)?.sourceInfo
    if (known.has(event.toolName) && source?.path === SELF) return
    if (event.toolName === 'codemode' && source?.source === 'builtin') return // its calls come through here one by one
    return {
      block: true,
      reason: `${event.toolName} would run on the Mac, so a pi with a container can't use it.`,
    }
  })

  // --- Which container, and what the model is told ---
  pi.on('session_start', async (_event, ctx) => {
    const saved: any = ctx.sessionManager
      .getEntries()
      .findLast((entry: any) => entry.customType === 'toolsproto-container')
    bound = (pi.getFlag('container') as string) || saved?.data.name
    ctx.ui.setStatus('container', bound ? `in ${bound}` : 'NO CONTAINER')
    if (!bound) return
    if (saved?.data.name !== bound) pi.appendEntry('toolsproto-container', { name: bound })
    try {
      const shared = String(pi.getFlag('share') ?? '')
        .split(',')
        .filter(Boolean)
      if (shared.length) await copyIn(bound, shared)
      project = await projectFiles(bound)
      const branch = await script(bound, 'git branch --show-current', [])
      ctx.ui.setStatus('container', `${branch.toString().trim()} in ${bound}`)
    } catch (error) {
      ctx.ui.notify(`Container ${bound}: ${error}`, 'error')
    }
    const task = process.env.TOOLSPROTO_TASK
    delete process.env.TOOLSPROTO_TASK
    if (task) {
      pi.sendUserMessage(task)
      pi.on('agent_settled', (_settled, settledCtx) => settledCtx.shutdown())
    }
  })
  pi.on('before_agent_start', (event) => {
    const options = event.systemPromptOptions
    options.cwd = WORKSPACE
    options.contextFiles.push(...(project?.context ?? []))
    options.skills.push(...((project?.skills ?? []) as typeof options.skills))
  })

  // An image pasted by the user is a temporary file on the Mac.
  pi.on('input', async (event) => {
    const pasted = event.text
      .match(/\S*\/pi-clipboard-[0-9a-f-]+\.\w+/g)
      ?.filter((path) => path.startsWith(tmpdir()) && existsSync(path))
    if (event.source === 'interactive' && pasted?.length) await copyIn(container(), pasted)
  })

  // --- Stand-in for the real `subagent` tool: a hidden pane on the Mac, with the same container ---
  pi.registerTool({
    name: 'subagent',
    label: 'subagent',
    description: 'Start a subagent in the same container',
    parameters: Type.Object({ role: Type.String(), task: Type.String() }),
    async execute(_id, { role, task }, _signal, _onUpdate, ctx) {
      const target = container()
      const depth = Number(pi.getFlag('depth') ?? 0) + 1
      if (depth > 2) throw new Error('Subagents can only be two levels deep')
      const agentDir = process.env.PI_CODING_AGENT_DIR!
      const settings = JSON.parse(readFileSync(join(agentDir, 'toolsproto-roles.json'), 'utf8'))[
        role
      ]
      if (!settings) throw new Error(`No role ${role}`)
      // Our own flags come first and don't depend on the role: the first extension to register a tool wins.
      const command = [
        process.execPath,
        process.argv[1],
        '-e',
        SELF,
        '--container',
        target,
        '--depth',
        String(depth),
        '--no-approve',
        // Several pis starting at once can fail to read settings.json, and then have no default model.
        '--model',
        `${ctx.model?.provider}/${ctx.model?.id}`,
      ]
      if (settings.extensions)
        command.push(
          '--no-extensions',
          ...settings.extensions.flatMap((path: string) => ['-e', path]),
        )
      if (settings.tools) command.push('--tools', settings.tools)
      if (settings.excludeTools) command.push('--exclude-tools', settings.excludeTools)
      const inherited = Object.entries(process.env).filter(([name]) =>
        /^(PATH|PI_CODING_AGENT_DIR|TOOLSPROTO_.*)$/.test(name),
      )
      const rex = (args: string[]) =>
        new Promise<string>((resolve, reject) =>
          execFile('rex', args, (error, stdout, stderr) =>
            error && !stdout ? reject(new Error(stderr || error.message)) : resolve(stdout),
          ),
        )
      const pane = {
        flavor: 'com.superlogical.terminal.shell',
        label: `toolsproto-${role}`,
        options: {
          command,
          cwd: ctx.cwd,
          env: { ...Object.fromEntries(inherited), TOOLSPROTO_TASK: task },
          size: { columns: 120, rows: 40 },
        },
      }
      const { block_id } = JSON.parse(
        await rex([
          'api',
          'call',
          '-s',
          process.env.REX_BLOCK!,
          'session.new_block',
          JSON.stringify(pane),
        ]),
      )
      rex(['wait', block_id, '--json']).then(
        (exit) =>
          pi.sendMessage({
            customType: 'subagent-exit',
            content: `Subagent ${role} ended: ${exit.trim()}`,
            display: true,
          }),
        () => {},
      )
      return { content: [{ type: 'text', text: `Started ${block_id}` }], details: { block_id } }
    },
  })
}
