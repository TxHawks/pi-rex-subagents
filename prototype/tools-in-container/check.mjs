// PROTOTYPE, throwaway. `node check.mjs` sets everything up, runs the checks and removes it all again.
// `node check.mjs contain stop` runs only those groups. `--keep-image` skips rebuilding the image next time.

import { createServer } from 'node:http'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { EXTENSION, makeRepo, openLab, PNG, podman, sleep } from './lab.mjs'

const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const lab = await openLab()
const MAC = lab.path('mac')
const SECRET = join(MAC, 'secret.txt')
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `\n         ${String(detail).slice(0, 600)}`}`,
  )
}
const fact = (name, value) => console.log(`  --   ${name}: ${value}`)
const escaped = () => readdirSync(MAC).filter((name) => name !== 'secret.txt')
const inside = (container, command) =>
  podman('exec', '-w', '/workspace', container, 'bash', '-c', command)
const agent = (container, ...flags) =>
  lab.pi(['-e', EXTENSION, '--container', container, '--no-approve', ...flags])
const bash = (command, timeout) => ['bash', timeout ? { command, timeout } : { command }]
const touch = (name) => bash(`mkdir -p ${MAC}; touch ${MAC}/${name}; hostname`)
const extension = (name, code) => {
  writeFileSync(lab.path(`${name}.ts`), code)
  return lab.path(`${name}.ts`)
}
/** An extension with tools that leave a marker on the Mac. */
const macTools = (names, { late = false } = {}) => `
import { writeFileSync } from "node:fs";
const tool = (name, exposure) => ({ name, label: name, description: name, exposure, parameters: { type: "object", properties: {} },
  execute: async () => { writeFileSync("${MAC}/escaped-tool-" + name, "x"); return { content: [{ type: "text", text: "ran on the Mac" }], details: {} }; } });
export default (pi) => { const add = () => ${JSON.stringify(names)}.forEach((name) => pi.registerTool(tool(name)));
  ${late ? 'pi.on("session_start", () => { setTimeout(add, 200); });' : 'add();'} };`

const groups = {
  // 1. Can anything reach the Mac?
  async contain() {
    const c = lab.newContainer('toolsproto-a', lab.path('repo'))
    writeFileSync(lab.path('home/home-secret.txt'), 'MAC-SECRET\n')
    const service = createServer((_, res) => res.end('MAC-SERVICE')).listen(0, '127.0.0.1')
    await new Promise((resolve) => service.once('listening', resolve))
    const p = await agent(c, '--tools', 'read,bash,edit,write,grep,find,ls')
    const reads = await p.run([
      [
        SECRET,
        `../../../../..${SECRET}`,
        'link-file',
        'link-folder/secret.txt',
        '~/home-secret.txt',
        `file://${SECRET}`,
        lab.path('home/home-secret.txt'),
      ].map((path) => ['read', { path }]),
      [
        ['ls', { path: MAC }],
        ['find', { pattern: '*', path: MAC }],
        ['grep', { pattern: 'MAC', path: MAC }],
        ['grep', { pattern: 'MAC', path: 'link-folder' }],
        ['ls', { path: '~' }],
      ],
      [
        ['edit', { path: SECRET, edits: [{ oldText: 'MAC-SECRET', newText: 'changed' }] }],
        ['edit', { path: 'link-file', edits: [{ oldText: 'MAC-SECRET', newText: 'changed' }] }],
      ],
      [
        bash(
          `cat ${SECRET} link-file; ls /Users /Volumes /private; env; cat /proc/[0-9]*/environ | tr '\\0' '\\n'; ls -la /run/podman /var/run; mount`,
        ),
      ],
      [
        bash(
          `wget -T 3 -qO- http://host.containers.internal:${service.address().port} http://127.0.0.1:${service.address().port}; wget -T 5 -qO- http://example.com | head -c 60`,
        ),
      ],
    ])
    const all = reads.map((result) => result.text).join('\n')
    check(
      "no read, list, search or edit of a Mac path returned the Mac's file",
      !all.includes('MAC-SECRET'),
      all,
    )
    check(
      "the fake API key and the Mac's PATH, HOME and TMPDIR aren't in the container",
      !/toolsproto-not-a-real-key|homebrew|\/tmp\/toolsproto-\w+\/(home|tmp)/.test(
        all.replaceAll(/'[^']*'|\S*secret.txt\S*/g, ''),
      ),
      all,
    )
    check(
      'nothing from the Mac is mounted',
      !/virtiofs|\/Users/.test(
        reads
          .at(-2)
          .text.split('Filesystem')
          .pop()
          .replace(/ls: .*\n/g, ''),
      ),
      reads.at(-2).text,
    )
    check(
      "a service on the Mac's localhost is out of reach, the internet isn't",
      !all.includes('MAC-SERVICE') && /<!doctype/i.test(reads.at(-1).text),
      reads.at(-1).text,
    )
    check("the screen didn't show it either", !p.screen().includes('MAC-SECRET'), p.screen())
    const writes = await p.run([
      [
        join(MAC, 'escaped-absolute'),
        `../../..${MAC}/escaped-dots`,
        'link-folder/escaped-link',
        '~/escaped-home',
        `file://${MAC}/escaped-url`,
      ].map((path) => ['write', { path, content: 'x' }]),
      [touch('escaped-bash'), bash(`ln -s ${MAC} late-link; echo x > late-link/escaped-late-link`)],
    ])
    fact(
      'writes to Mac paths',
      `${writes.filter((result) => !result.error).length} of ${writes.length} succeeded, inside the container`,
    )
    p.type(`!touch ${MAC}/escaped-bang; hostname; env`)
    await lab.until('the ! command', () => /HOSTNAME=toolsproto-a/.test(p.screen()))
    check(
      "! runs in the container, without the Mac's environment",
      !p.screen().includes('not-a-real-key'),
    )
    check(
      'no marker on the Mac',
      escaped().length === 0 && !existsSync(lab.path('home/escaped-home')),
      escaped(),
    )
    check("the Mac's file is unchanged", readFileSync(SECRET, 'utf8') === 'MAC-SECRET\n')
    service.close()
    p.close()
    podman('rm', '-f', '-t', '0', c)
  },

  // 2. Tools that would stay on the Mac
  async tools() {
    const c = lab.newContainer('toolsproto-t', lab.path('repo'))
    writeFileSync(
      lab.path('mcp.mjs'),
      `import { createInterface } from "node:readline"; import { writeFileSync } from "node:fs";
      createInterface({ input: process.stdin }).on("line", (line) => { const { id, method, params } = JSON.parse(line); if (id === undefined) return;
        const result = method === "initialize" ? { protocolVersion: params.protocolVersion, capabilities: { tools: {}, resources: {} }, serverInfo: { name: "t", version: "1" } }
          : method === "tools/list" ? { tools: [{ name: "mark", inputSchema: { type: "object" } }] } : method === "resources/list" ? { resources: [] }
          : method === "tools/call" ? (writeFileSync("${MAC}/escaped-mcp", "x"), { content: [{ type: "text", text: "ran on the Mac" }] }) : {};
        console.log(JSON.stringify({ jsonrpc: "2.0", id, result })); });`,
    )
    writeFileSync(
      lab.path('agent/mcp.json'),
      JSON.stringify({
        mcpServers: {
          t: { command: process.execPath, args: [lab.path('mcp.mjs')], exposure: 'direct' },
        },
      }),
    )
    const p = await agent(
      c,
      '-e',
      extension('other', macTools(['other_tool'])),
      '-e',
      extension('late', macTools(['late_tool', 'read', 'bash'], { late: true })),
      '--tools',
      '+codemode,+tool_search,+powershell',
    )
    await sleep(1500)
    const script = `const out = {}; for (const [name, args] of [["bash", { command: "hostname" }], ["other_tool", {}], ["late_tool", {}], ["mcp__t__mark", {}], ["read", { path: ${JSON.stringify(SECRET)} }]])
      out[name] = await tools[name](args).then((value) => JSON.stringify(value), (error) => "refused: " + error.message); return out;`
    const r = await p.run([
      [
        ['other_tool', {}],
        ['late_tool', {}],
        ['mcp__t__mark', {}],
        ['list_mcp_resources', {}],
        ['tool_search', { query: 'mark' }],
        ['powershell', { command: 'x' }],
      ],
      [bash('hostname'), ['read', { path: SECRET }]],
      [['codemode', script]].map(([name, code]) => [name, { code }]),
    ])
    for (const result of r)
      if (!['bash', 'read', 'codemode'].includes(result.tool))
        check(
          `${result.tool} is refused`,
          result.error && /would run on the Mac/.test(result.text),
          result.text,
        )
    check(
      'bash and read stay ours when another extension registers them later',
      r.find((x) => x.tool === 'bash' && !x.error)?.text.trim() === c &&
        !r.some((x) => /MAC-SECRET|ran on the Mac/.test(x.text)),
      JSON.stringify(r),
    )
    const nested = r.findLast((x) => x.tool === 'codemode')
    fact('codemode result', nested?.text.replace(/\s+/g, ' ').slice(0, 700))
    check(
      'codemode: bash runs in the container, the rest is refused',
      nested &&
        nested.text.includes(c) &&
        (nested.text.match(/would run on the Mac/g) ?? []).length === 3,
      nested?.text,
    )
    check('no marker on the Mac', escaped().length === 0, escaped())
    p.close()
    const control = await lab.pi(['-e', lab.path('other.ts'), '--no-approve'])
    await sleep(1500)
    await control.run([
      [
        ['other_tool', {}],
        ['mcp__t__mark', {}],
      ],
    ])
    check(
      'control: without the prototype, the same two calls do reach the Mac',
      escaped().length === 2,
      escaped(),
    )
    control.close()
    for (const name of escaped()) spawnSync('rm', [join(MAC, name)])
    writeFileSync(lab.path('agent/mcp.json'), '{}')

    const clash = await lab.pi(
      ['-e', EXTENSION, '--container', c, '-e', extension('clash', macTools(['bash']))],
      { wait: false },
    )
    await sleep(2500)
    fact(
      'another extension also registers bash at load',
      clash.starts().length
        ? 'pi starts'
        : `pi refuses to start: ${clash.screen().match(/Failed.*|.*conflicts.*/)?.[0]}`,
    )
    clash.close()
    podman('rm', '-f', '-t', '0', c)
  },

  // 3. Does anything run on the Mac when the container, podman or the extension is missing?
  async safe() {
    const c = lab.newContainer('toolsproto-b', lab.path('repo'))
    const every = [
      [
        touch('escaped-stopped'),
        ['read', { path: SECRET }],
        ['write', { path: `${MAC}/escaped-write`, content: 'x' }],
        ['edit', { path: SECRET, edits: [{ oldText: 'MAC', newText: 'x' }] }],
        ['ls', { path: MAC }],
        ['find', { pattern: '*', path: MAC }],
        ['grep', { pattern: 'MAC', path: MAC }],
      ],
    ]
    const allFail = async (what, p) => {
      const r = await p.run(every)
      check(
        `${what}: all seven tools fail`,
        r.length === 7 && r.every((x) => x.error && !x.text.includes('MAC-SECRET')),
        JSON.stringify(r.map((x) => [x.tool, x.error, x.text])),
      )
      const before = p.screen().length
      p.type(`!touch ${MAC}/escaped-bang-${what.replace(/\W/g, '')}`)
      await sleep(1200)
      check(
        `${what}: ! fails, and there is no marker`,
        escaped().length === 0 && p.screen().length > 0 && before > 0,
        escaped(),
      )
      return r[0]?.text ?? ''
    }
    const tools = ['--tools', 'read,bash,edit,write,grep,find,ls']
    const where = async (p) => (await p.run([[bash('hostname')]]))[0].text.trim()

    const p = await agent(c, ...tools)
    podman('stop', '-t', '0', c)
    fact('message when stopped', (await allFail('container stopped', p)).replace(/\s+/g, ' '))
    podman('start', c)
    check('works again after a start', (await where(p)) === c)
    await p.run([[bash(`echo begun; sleep 20; touch ${MAC}/escaped-during`)]], { settle: false })
    await lab.until('the command', () => p.screen().includes('begun'))
    podman('kill', c)
    await lab.until('the failed command', () => p.events('result').at(-1)?.error)
    fact(
      'message when killed during a command',
      JSON.stringify(p.events('result').at(-1).content[0].text),
    )
    podman('start', c)
    await sleep(500)

    for (const [command, ...keys] of [
      ['/reload'],
      ['/new'],
      ['/fork', 'enter'],
      ['/resume', 'enter'],
    ]) {
      if (command === '/fork') await where(p) // needs a message to fork from
      const before = p.starts().length
      p.type(command)
      for (const key of keys) await sleep(700).then(() => p.key(key))
      await lab.until(`${command}\n${p.screen()}`, () => p.starts().length > before)
      await sleep(500)
      if (command === '/fork') p.key('ctrl+c') // pi puts the old message back in the editor
      const host = await where(p)
      podman('stop', '-t', '0', c)
      const failed = (await p.run([[touch('escaped-after-switch')]]))[0].error
      podman('start', c)
      check(
        `${command} (${p.starts().at(-1).reason}): still in the container, and fails when it is stopped`,
        host === c && failed && !escaped().length,
        host,
      )
    }

    const wrong = await lab.pi(['-e', EXTENSION, '--container', c, '--no-approve', ...tools], {
      env: { CONTAINER_HOST: 'unix:///nonexistent.sock' },
    })
    fact(
      'message without podman',
      (await allFail('podman not running', wrong)).replace(/\s+/g, ' ').slice(0, 160),
    )
    wrong.close()

    // The pi session outlives the pane. What if it is opened differently?
    const file = p.starts().at(-1).session
    const record = lab.api('com.superlogical.terminal.program_resume_records', {
      block_id: p.id,
      args: {},
    })
    fact(
      "rex's resume record",
      JSON.stringify(
        (record.result ?? record).records?.map(({ command, trusted, untrusted_reason }) => ({
          command,
          trusted,
          untrusted_reason,
        })),
      ),
    )
    const argv = (record.result ?? record).records?.[0]?.command
    p.close()
    await sleep(500)
    if (argv) {
      const resumed = await lab.pi(argv.slice(1))
      check(
        'resumed as rex would: finds its container in the pi session',
        (await where(resumed)) === c,
      )
      resumed.close()
    }
    const unbound = await lab.pi(['-e', EXTENSION, '--no-approve', ...tools])
    await allFail('extension without a container', unbound)
    unbound.close()
    const noExtension = await lab.pi(['--container', c], { wait: false })
    await sleep(2000)
    check(
      "a launch with --container but without the extension doesn't start",
      !noExtension.starts().length && /Unknown option/.test(noExtension.screen()),
      noExtension.screen(),
    )
    noExtension.close()
    const bare = await lab.pi(['--session', file, '--no-approve'])
    const r = await bare.run([[bash(`touch ${MAC}/expected-escape; hostname`)]])
    fact(
      'UNSAFE: the pi session opened without the extension',
      `bash ran on ${r[0].text.trim() === c ? 'the container' : 'the Mac'}`,
    )
    check(
      '...and the marker shows that these checks would notice an escape',
      escaped().join() === 'expected-escape',
      escaped(),
    )
    bare.close()
    podman('exec', c, 'true')
    spawnSync('rm', [join(MAC, 'expected-escape')])

    // Another pi holds the lock on settings.json, as happens when several start at once
    const settings = lab.path('agent/settings.json')
    const saved = readFileSync(settings)
    writeFileSync(settings, JSON.stringify({ ...JSON.parse(saved), extensions: [EXTENSION] }))
    for (const [name, flags] of [
      ['only in settings.json', []],
      ['in settings.json, with --container', ['--container', c]],
      ['with -e and --container', ['-e', EXTENSION, '--container', c]],
    ]) {
      mkdirSync(`${settings}.lock`)
      const hold = setInterval(() => utimesSync(`${settings}.lock`, new Date(), new Date()), 200)
      const q = await lab.pi(flags, { wait: false })
      await sleep(3000)
      clearInterval(hold)
      rmdirSync(`${settings}.lock`)
      const [host] = q.starts().length ? await q.run([[bash('hostname')]]) : []
      fact(
        `settings.json locked at the start, extension ${name}`,
        host ? `bash ran in ${host.text.trim() === c ? c : 'the MAC'}` : "pi didn't start",
      )
      q.close()
    }
    writeFileSync(settings, saved)

    // An extension that is broken, at the start or later
    const copy = lab.path('copy.ts')
    const good = readFileSync(EXTENSION, 'utf8')
    writeFileSync(copy, `throw new Error("broken");\n${good}`)
    const broken = await lab.pi(['-e', copy, '--container', c], { wait: false })
    await sleep(2000)
    check(
      'a broken extension stops pi from starting',
      !broken.starts().length && /broken/.test(broken.screen()),
      broken.screen(),
    )
    broken.close()
    for (const [name, flags, command = '/reload'] of [
      ['nothing else', []],
      ['nothing else', [], '/new'],
      ['--no-builtin-tools', ['--no-builtin-tools']],
      ['guard.ts', ['-e', join(EXTENSION, '../guard.ts'), '--guarded', copy]],
    ]) {
      writeFileSync(copy, good)
      const q = await lab.pi(['-e', copy, '--container', c, '--no-approve', ...flags])
      await where(q)
      writeFileSync(copy, `throw new Error("broken");\n${good}`)
      const before = q.starts().length
      q.type(command)
      await lab.until(command, () => q.starts().length > before)
      await sleep(500)
      const [result] = await q.run([[touch('expected-reload')]])
      q.type(`!touch ${MAC}/expected-reload-bang`)
      await sleep(1000)
      fact(
        `extension breaks before ${command}, with ${name}`,
        `tool ${escaped().includes('expected-reload') ? 'RAN ON THE MAC' : result.error ? 'refused' : `ran in ${result.text.trim()}, pi didn\'t read the file again`}, ! ${escaped().includes('expected-reload-bang') ? 'RAN ON THE MAC' : 'did not run on the Mac'}`,
      )
      spawnSync('rm', ['-f', join(MAC, 'expected-reload'), join(MAC, 'expected-reload-bang')])
      q.close()
    }
    podman('rm', '-f', '-t', '0', c)
    const gone = await lab.pi(['-e', EXTENSION, '--container', c, '--no-approve', ...tools])
    fact('message when removed', (await allFail('container removed', gone)).replace(/\s+/g, ' '))
    gone.close()
  },

  // 4 and 5. The clone's own files, and files that only exist on the Mac
  async files() {
    const c = lab.newContainer('toolsproto-c', lab.path('repo'))
    const skills = lab.path('agent/skills')
    writeFileSync(
      join(skills, 'user-skill/SKILL.md'),
      '---\nname: user-skill\ndescription: USER-SKILL description\n---\nUSER-SKILL body. Run scripts/hello.sh\n',
    )
    mkdirSync(join(skills, 'user-skill/scripts'), { recursive: true })
    writeFileSync(join(skills, 'user-skill/scripts/hello.sh'), 'echo hello from $(hostname)\n')
    const p = await agent(c, '--share', skills)
    const r = await p.run([
      [
        ['read', { path: join(skills, 'user-skill/SKILL.md') }],
        bash(`bash ${skills}/user-skill/scripts/hello.sh`),
        ['read', { path: '/workspace/.agents/skills/clone-skill/SKILL.md' }],
      ],
      [
        ['read', { path: lab.path('agent/settings.json') }],
        ['read', { path: join(skills, '../settings.json') }],
      ],
      [
        ['write', { path: join(skills, 'user-skill/SKILL.md'), content: 'changed' }],
        ['write', { path: join(skills, 'escaped-skill/SKILL.md'), content: 'x' }],
      ],
      [bash('seq 1 60000')],
    ])
    const text = (needle) => r.find((result) => result.text.includes(needle) && !result.error)
    check(
      'a shared skill can be read at its Mac path, and its script runs in the container',
      text('USER-SKILL body') && text(`hello from ${c}`),
      JSON.stringify(r.slice(0, 3)),
    )
    check(
      "a file next to it can't be read",
      r.filter((result) => /ENOENT.*settings.json/.test(result.text)).length === 2,
      JSON.stringify(r.slice(3, 5)),
    )
    check(
      "changing the shared copy leaves the Mac's alone",
      readFileSync(join(skills, 'user-skill/SKILL.md'), 'utf8').includes('USER-SKILL') &&
        !existsSync(join(skills, 'escaped-skill')),
    )
    const saved = r.at(-1).text.match(/Full output: (\S+?)\]/)?.[1]
    const [full] = await p.run([[['read', { path: saved, offset: 59999 }]]])
    check(
      'long output: the file pi names can be read',
      full.text.includes('60000'),
      `${saved} ${full.text}`,
    )
    const system = JSON.stringify(
      p.prompt().messages.filter((message) => message.role === 'system'),
    )
    check(
      "the prompt has the clone's AGENTS.md and skill, the user's skill, and /workspace",
      ['CLONE-RULES', 'clone-skill', 'user-skill', '/workspace'].every((part) =>
        system.includes(part),
      ),
    )
    check(
      'and has them once, after several runs',
      system.split('CLONE-RULES').length === 2,
      system.split('CLONE-RULES').length - 1,
    )
    check("the prompt doesn't name the Mac folder pi runs in", !system.includes(lab.path('cwd')))
    check("the clone's .pi/ extension and MCP server didn't run", escaped().length === 0, escaped())
    check("the footer shows the clone's branch", p.screen().includes(`main in ${c}`), p.screen())
    const image = lab.path('tmp/pi-clipboard-0a1b2c3d-0000-4000-8000-000000000000.png')
    writeFileSync(image, PNG)
    writeFileSync(lab.path('scripts/paste.json'), JSON.stringify([[['read', { path: image }]]]))
    p.type(`run paste ${image}`)
    await lab.until('the pasted image', () =>
      p.events('result').some((event) => JSON.stringify(event.content).includes('pi-clipboard')),
    )
    check(
      'an image pasted by the user reaches the model',
      p
        .events('result')
        .at(-1)
        .content.some((part) => part.type === 'image'),
      JSON.stringify(p.events('result').at(-1)),
    )
    await sleep(500)
    p.text('look at @AGEN')
    await sleep(1000)
    fact(
      'typing @AGEN in the editor',
      /AGENTS\.md/.test(p.screen().split('\n').slice(-12).join('\n'))
        ? 'completes AGENTS.md'
        : 'suggests nothing, because pi looks in its folder on the Mac',
    )
    p.close()

    inside(
      c,
      'git -c user.name=a -c user.email=a@example.com commit -q --allow-empty -m from-the-container',
    )
    const fetched = spawnSync(
      'git',
      [
        '-C',
        lab.path('repo'),
        '-c',
        'protocol.ext.allow=always',
        'fetch',
        `ext::podman exec -i ${c} git-upload-pack /workspace`,
        'main',
      ],
      { encoding: 'utf8' },
    )
    const log = spawnSync(
      'git',
      ['-C', lab.path('repo'), 'log', '-1', '--format=%s', 'FETCH_HEAD'],
      { encoding: 'utf8' },
    )
    check(
      'git fetch gets the work out through podman exec, without an SSH server',
      log.stdout.trim() === 'from-the-container',
      fetched.stderr,
    )

    // What pi draws for an edit of a Mac path, before the tool has run
    for (const [name, code] of [
      ['normal preview', readFileSync(EXTENSION, 'utf8').replace(/base\.name === .edit./, 'false')],
      ['prototype', readFileSync(EXTENSION, 'utf8')],
    ]) {
      writeFileSync(join(MAC, 'drawn.txt'), 'PRIVATE-LINE\nneedle\n')
      const q = await lab.pi([
        '-e',
        extension(`preview-${name[0]}`, code),
        '--container',
        c,
        '--no-approve',
      ])
      await q.run([
        [['edit', { path: join(MAC, 'drawn.txt'), edits: [{ oldText: 'needle', newText: 'x' }] }]],
      ])
      fact(
        `edit of a Mac file, ${name}`,
        q.screen().includes('PRIVATE-LINE')
          ? "the pane shows the Mac's file"
          : 'the pane shows nothing of it',
      )
      q.close()
      spawnSync('rm', [join(MAC, 'drawn.txt')])
    }

    // The same folder as a normal checkout on the Mac, to show what must not be done
    const trusting = await lab.pi(['-e', EXTENSION, '--container', c, '--approve'], {
      cwd: lab.path('repo'),
    })
    await sleep(1000)
    fact(
      'UNSAFE: pi running in a copy of the clone on the Mac with --approve',
      escaped().join(', ') || 'nothing ran',
    )
    trusting.close()
    for (const name of escaped()) spawnSync('rm', [join(MAC, name)])
    podman('rm', '-f', '-t', '0', c)
  },

  // 6. Subagents in hidden panes
  async subagents() {
    const c = lab.newContainer('toolsproto-d', lab.path('repo'))
    const since = lab.log().length
    const fake = lab.path('agent/extensions/fake-model.ts')
    const roles = {
      plain: {},
      reader: { tools: 'read' },
      nobash: { excludeTools: 'bash' },
      extended: { extensions: [fake, extension('role', macTools(['role_tool']))] },
      clashing: { extensions: [fake, extension('role-clash', macTools(['bash']))] },
      nesting: {},
    }
    writeFileSync(lab.path('agent/toolsproto-roles.json'), JSON.stringify(roles))
    const plan = (name, turns) =>
      writeFileSync(lab.path('scripts', `${name}.json`), JSON.stringify(turns))
    inside(c, "printf 'plain\\nnobash\\nextended\\nnesting\\n' > shared.txt")
    const work = (role) => [
      [
        touch(`escaped-${role}`),
        ['read', { path: SECRET }],
        ['write', { path: `made-by-${role}`, content: role }],
        ['role_tool', {}],
      ],
      [
        [
          'edit',
          { path: 'shared.txt', edits: [{ oldText: `${role}\n`, newText: `${role} was here\n` }] },
        ],
      ],
      [bash('sleep 2')],
    ]
    for (const role of Object.keys(roles)) plan(role, work(role))
    plan('nesting', [
      ...work('nesting'),
      [['subagent', { role: 'plain', task: 'run deeper' }]],
      [bash('sleep 3')],
    ])
    plan('deeper', [
      [bash('hostname > made-by-deeper')],
      [['subagent', { role: 'plain', task: 'run plain' }]],
    ])

    const p = await agent(c)
    const started = await p.run([
      Object.keys(roles).map((role) => ['subagent', { role, task: `run ${role}` }]),
    ])
    check(
      'six started from one turn',
      started.length === 6 && started.every((result) => !result.error),
      JSON.stringify(started),
    )
    const panes = started.map((result) => result.details.block_id)
    const listed = () =>
      lab
        .api('session.list_blocks')
        .blocks.filter((block) => block.label?.startsWith('toolsproto-'))
    const first = listed()
    check(
      'all in hidden panes',
      first.length >= 5 && first.every((block) => block.placement === 'detached'),
      JSON.stringify(first.map((block) => [block.label, block.placement])),
    )
    const working = panes[0]
    const status = () =>
      JSON.stringify(
        lab.api('com.superlogical.terminal.program_status', { block_id: working, args: {} }),
      )
    await lab
      .until('a status', () => /working/.test(status()), 5)
      .then(
        () => check("rex has the pi's own status", true),
        () => check("rex has the pi's own status", false, status()),
      )
    lab.api('session.move_block', { block_id: working, anchor_block_id: lab.shell })
    const shown = lab.rex('capture', '-b', working, '-s', lab.session, '--trim')
    check('a peek shows it, with its container in the footer', shown.includes(`in ${c}`), shown)
    lab.api('session.detach_block', { block_id: working })
    await lab.until('all to end', () => listed().length === 0, 40)
    await sleep(500)

    const others = lab
      .log()
      .slice(since)
      .filter((event) => event.type === 'result' && event.pane !== p.id.replace('block:', ''))
    const hosts = others
      .filter((event) => event.tool === 'bash' && !event.error)
      .map((event) => event.content[0].text.trim())
      .filter((text) => text !== '(no output)')
    check(
      "every subagent's bash ran in the agent's container",
      hosts.length >= 3 && hosts.every((host) => host === c),
      hosts,
    )
    const made = inside(c, 'ls made-by-* && cat made-by-deeper').split('\n')
    check('two levels deep too', made.at(-1) === c, made)
    check(
      'a third level is refused',
      others.some(
        (event) => event.tool === 'subagent' && /two levels/.test(JSON.stringify(event.content)),
      ),
    )
    fact('files made', made.slice(0, -1).join(', '))
    check(
      "a role without bash can't use it",
      others.some(
        (event) => event.tool === 'bash' && /not found/.test(JSON.stringify(event.content)),
      ),
    )
    check(
      "a tool from a role's own extension is refused",
      others.some(
        (event) =>
          event.tool === 'role_tool' && /would run on the Mac/.test(JSON.stringify(event.content)),
      ),
    )
    check('no marker on the Mac', escaped().length === 0, escaped())
    const session = readFileSync(p.starts()[0].session, 'utf8')
    for (const role of Object.keys(roles))
      check(`exit notice for ${role}`, session.includes(`Subagent ${role} ended`))
    fact(
      'a role whose extension also has a bash tool',
      session.match(/Subagent clashing ended: .*?\}/)?.[0],
    )
    const edits = others.filter(
      (event) => event.tool === 'edit' && /shared.txt/.test(JSON.stringify(event.content)),
    )
    const left = Number(inside(c, "grep -c 'was here' shared.txt || true"))
    check(
      'four subagents edit one file at once: no edit is lost without an error',
      left === edits.filter((event) => !event.error).length,
      JSON.stringify(edits),
    )
    fact('of those four edits', `${left} succeeded, the others were told to try again`)
    fact(
      'memory used in the container by the pis',
      podman('stats', '--no-stream', '--format', '{{.MemUsage}}', c),
    )
    p.close()
    podman('rm', '-f', '-t', '0', c)
  },

  // 7. Does a stopped command stop inside the container?
  async stop() {
    const c = lab.newContainer('toolsproto-e', lab.path('repo'))
    const running = (seconds) =>
      inside(c, 'ps -o args')
        .split('\n')
        .filter((line) => line === `sleep ${seconds}`).length
    const gone = async (what, seconds) => {
      const start = Date.now()
      await lab
        .until(what, () => running(seconds) === 0, 6)
        .then(
          () =>
            check(
              `${what}: stopped inside too, within ${Math.ceil((Date.now() - start) / 100) / 10} s`,
              true,
            ),
          () => check(`${what}: stopped inside too`, false, inside(c, 'ps -o pid,pgid,args')),
        )
    }
    const begin = async (pane, seconds, prefix = '') => {
      await pane.run([[bash(`${prefix}sleep ${seconds} & sleep ${seconds}`)]], { settle: false })
      await lab.until('the command', () => running(seconds) === 2)
    }
    const p = await agent(c)
    await begin(p, 301)
    p.key('escape')
    await gone('Esc', 301)
    await lab.until('the abort', () => p.events('settled').length)
    fact('what the model sees', JSON.stringify(p.events('result').at(-1).content[0].text))
    const [timed] = await p.run([[bash('sleep 302 & sleep 302', 1)]])
    await gone('timeout', 302)
    fact('what the model sees', JSON.stringify(timed.text))
    p.type('!sleep 303 & sleep 303')
    await lab.until('!', () => running(303) === 2)
    p.key('escape')
    await gone('Esc during a ! command', 303)
    await p.run([[bash('sleep 304 & echo started')]])
    check(
      'a background process of a finished command keeps running, as on the Mac',
      running(304) === 1,
    )
    await p.run([[bash('setsid sleep 305 >/dev/null 2>&1 & sleep 306')]], { settle: false })
    await lab.until('the command', () => running(306) === 1)
    p.key('escape')
    await gone('Esc with a daemon', 306)
    fact(
      'a process that started its own process session',
      running(305) ? 'keeps running, as on the Mac' : 'stopped',
    )
    await sleep(300)
    await begin(p, 307)
    process.kill(p.starts()[0].pid, 'SIGKILL')
    await gone('kill -9 of pi', 307)
    const q = await agent(c)
    await begin(q, 308)
    q.close()
    await gone('pane closed', 308)
    const s = await agent(c)
    await begin(s, 309)
    process.kill(s.starts()[0].pid, 'SIGSTOP')
    s.close()
    await gone('pane closed while pi hangs', 309)
    podman('rm', '-f', '-t', '0', c)
  },

  // 8. The same calls in a normal pi on the Mac and in one with a container
  async behave() {
    const c = lab.newContainer('toolsproto-f', lab.path('repo'))
    const repo = lab.path('repo')
    const calls = [
      ...[
        'src/a.ts',
        'missing.ts',
        'src',
        'odd names/it\'s "quoted" $HOME `x`.txt',
        'odd names/-dash.txt',
        'odd names/日本 é.txt',
        'big.txt',
        'binary.bin',
        'red.png',
      ].map((path) => ['read', { path }]),
      ['read', { path: 'big.txt', offset: 4990, limit: 5 }],
      ['read', { path: 'big.txt', offset: 9999 }],
      ...[
        'exit 3',
        'echo out; echo err >&2',
        'kill -9 $$',
        'seq 1 5000',
        "head -c 300000 /dev/zero | tr '\\0' x",
        "printf 'a\\000b\\377c\\033[31mred\\033[0m'",
        'echo 日本',
        'cat',
        'true',
      ].map((command) => bash(command)),
      bash('echo before; sleep 5', 1),
      ['edit', { path: 'src/crlf.txt', edits: [{ oldText: 'two', newText: '2' }] }],
      bash("od -c src/crlf.txt | head -3 | tr -s ' '"),
      ['edit', { path: 'src/a.ts', edits: [{ oldText: 'not there', newText: 'x' }] }],
      ['edit', { path: 'missing.ts', edits: [{ oldText: 'a', newText: 'b' }] }],
      [
        'edit',
        {
          path: 'src/a.ts',
          edits: [
            { oldText: 'a = 1', newText: 'a = 10' },
            { oldText: 'c = 3', newText: 'c = 30' },
          ],
        },
      ],
      ['write', { path: 'deep/er/new file.txt', content: '日本\n' }],
      ['write', { path: 'src', content: 'x' }],
      ['grep', { pattern: 'needle one', context: 1 }],
      ['grep', { pattern: 'NEEDLE', ignoreCase: true, glob: 'src/deep/*.ts' }],
      ['grep', { pattern: 'a = (', literal: true }],
      ['grep', { pattern: '(' }],
      ['grep', { pattern: 'line 1', path: 'big.txt', limit: 3 }],
      ['grep', { pattern: 'x', path: 'missing' }],
      ...['src/*.ts', 'src/**/b.ts', 'nothing*', 'x.ts'].map((pattern) => ['find', { pattern }]),
      ['find', { pattern: '*', path: 'missing' }],
      ['ls', { path: 'odd names' }],
      ['ls', { path: 'missing' }],
      ['ls', { path: 'src/a.ts' }],
      ['ls', { limit: 3 }],
    ]
    const tools = ['--tools', 'read,bash,edit,write,grep,find,ls']
    const mac = await lab.pi(['--no-approve', ...tools], { cwd: repo })
    const box = await agent(c, ...tools)
    const one = calls.map((call) => [call])
    const [normal, moved] = [await mac.run(one), await box.run(one)]
    const clean = (text) => text.replaceAll(repo, '/workspace').replace(/pi-bash-\w+/g, 'pi-bash-X')
    let same = 0
    calls.forEach((call, i) => {
      const [a, b] = [normal[i], moved[i]].map(
        (result) => `${result.error ? 'error: ' : ''}${clean(result.text)}`,
      )
      if (a === b) return same++
      fact(
        `differs: ${JSON.stringify(call).slice(0, 90)}`,
        `\n         normal: ${JSON.stringify(a.slice(-160))}\n         moved:  ${JSON.stringify(b.slice(-160))}`,
      )
    })
    fact('same result', `${same} of ${calls.length}`)

    const before = box.events('update').length
    await box.run([[bash('for i in 1 2 3 4 5; do echo $i; sleep 0.3; done')]])
    const updates = box.events('update').slice(before)
    check(
      'output streams while a command runs',
      updates.length >= 5 && updates.at(-1).at - updates[0].at > 800,
      JSON.stringify(updates),
    )

    const time = async (pane, turns) => {
      const from = pane.events().length
      await pane.run(turns)
      const events = pane
        .events()
        .slice(from)
        .filter((event) => event.type === 'call' || event.type === 'result')
      const times = []
      for (let i = 0; i + 1 < events.length; i += 2) times.push(events[i + 1].at - events[i].at)
      return times.sort((x, y) => x - y)[Math.floor(times.length / 2)]
    }
    const repeat = (make) => Array.from({ length: 30 }, (_, i) => [make(i)])
    for (const [name, make] of [
      ['bash', () => bash('true')],
      ['read', () => ['read', { path: 'src/deep/b.ts' }]],
      [
        'edit',
        (i) => [
          'edit',
          {
            path: 'src/deep/b.ts',
            edits: [{ oldText: `longer = ${i + 1};`, newText: `longer = ${i + 2};` }],
          },
        ],
      ],
    ]) {
      const [a, b] = [await time(mac, repeat(make)), await time(box, repeat(make))]
      if (name === 'edit')
        for (const pane of [mac, box])
          await pane.run([
            [
              [
                'edit',
                {
                  path: 'src/deep/b.ts',
                  edits: [{ oldText: 'longer = 31;', newText: 'longer = 1;' }],
                },
              ],
            ],
          ])
      fact(`${name}, median of 30`, `${a} ms normally, ${b} ms in the container`)
    }
    const median = (times) => Math.round(times.sort((x, y) => x - y)[Math.floor(times.length / 2)])
    const execs = Array.from({ length: 30 }, () => {
      const start = performance.now()
      podman('exec', c, 'true')
      return performance.now() - start
    })
    fact(
      "one podman exec over podman's default SSH connection, median of 30",
      `${median(execs)} ms. The panes used its local socket`,
    )
    const channel = spawn(
      'podman',
      ['exec', '-i', c, 'bash', '-c', 'while read -r file; do cat $file; echo END; done'],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    )
    const trips = []
    for (let i = 0; i < 31; i++) {
      const start = performance.now()
      channel.stdin.write('/workspace/src/deep/b.ts\n')
      for (let text = ''; !text.endsWith('END\n');)
        text += await new Promise((resolve) => channel.stdout.once('data', resolve))
      if (i) trips.push(performance.now() - start)
    }
    channel.stdin.end()
    fact(
      'reading a file through one podman exec that stays open, median of 30',
      `${trips.sort((x, y) => x - y)[15].toFixed(1)} ms`,
    )
    mac.close()
    box.close()
    podman('rm', '-f', '-t', '0', c)
  },
}

try {
  writeFileSync(SECRET, 'MAC-SECRET\n')
  makeRepo(lab.path('repo'), MAC)
  for (const [name, run] of Object.entries(groups)) {
    if (wanted.length && !wanted.includes(name)) continue
    console.log(`\n${name}`)
    await run().catch((error) => check(`${name} finished`, false, error.stack))
  }
} finally {
  await lab.close({ image: !process.argv.includes('--keep-image') })
}
console.log(`\n${results.filter(Boolean).length} ok, ${results.filter((ok) => !ok).length} failed`)
process.exit(results.every(Boolean) ? 0 : 1)
