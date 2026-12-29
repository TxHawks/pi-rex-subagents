// Tests the filter against a separate, throwaway rex server, with a stand-in for the Rex app.
//   node --test rex-app-filter.test.mjs
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { createRules, startFilter } from './rex-app-filter.mjs';
import { standIn } from './stand-in-app.mjs';

const exec = promisify(execFile);
const filterPath = new URL('./rex-app-filter.mjs', import.meta.url).pathname;
const dir = fs.mkdtempSync('/tmp/rexfilter-'); // short, because socket paths are limited to 104 bytes
fs.chmodSync(dir, 0o700);
fs.mkdirSync(`${dir}/home`);
fs.writeFileSync(`${dir}/init.lua`, '');
const inner = `${dir}/inner.sock`;
const filtered = `${dir}/filtered.sock`;

// Nothing from the real rex setup may leak in, and nothing may start a server by itself.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(REX|XDG|OSC)/.test(k)));
Object.assign(env, { HOME: `${dir}/home`, SHELL: '/bin/sh', REX_AUTOSTART: '0', REX_RUNTIME_DIR: `${dir}/run` });
const REX = (await exec('which', ['rex'])).stdout.trim();
const rex = async (socket, ...args) =>
  (await exec(REX, ['-S', `unix://${socket}`, ...args], { env, timeout: 20000 })).stdout;

const logs = [];
let rexServer;
let filter;

before(async () => {
  const flags = ['--listen', `unix://${inner}`, '--state-dir', `${dir}/state`, '--config', `${dir}/init.lua`];
  rexServer = spawn(REX, ['server', 'run', ...flags], { env, stdio: 'ignore' });
  for (let i = 0; i < 100 && !fs.existsSync(inner); i++) await new Promise((r) => setTimeout(r, 100));
  filter = await startFilter(filtered, () => net.connect(inner), (line) => logs.push(line));
  await rex(inner, 'api', 'call', 'session.create', '{"label":"work"}');
});

after(async () => {
  filter?.close();
  rexServer?.kill();
  await new Promise((r) => rexServer.once('exit', r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('without the filter, a request from inside reaches the app', async () => {
  const app = await standIn(inner, 'direct');
  await rex(inner, 'api', 'call', 'client.perform', JSON.stringify({ client_id: app.id, action: 'test.harmless' }));
  assert.deepEqual(app.performed, ['test.harmless']);
  app.close();
});

test('with the filter, the app never sees it, and the asker is told "refused"', async () => {
  const app = await standIn(filtered, 'filtered', { compress: true }); // the filter must turn this off
  const started = Date.now();
  await assert.rejects(
    rex(inner, 'api', 'call', 'client.perform', JSON.stringify({ client_id: app.id, action: 'test.harmless' })),
    (error) => /may not control the app|refused/i.test(error.stderr),
  );
  assert.ok(Date.now() - started < 3000, 'refused at once, not after a timeout');
  assert.deepEqual(app.performed, []);
  assert.ok(app.events.every((e) => e.payload.type !== 'client_perform_requested'));
  assert.ok(logs.some((line) => line === 'withheld client_perform_requested (test.harmless)'));

  // The connection still works, and events are numbered without a gap.
  assert.ok((await app.call('session.list', {})).payload);
  await rex(inner, 'api', 'call', 'session.create', '{"label":"later"}');
  await new Promise((r) => setTimeout(r, 300));
  const numbers = app.events.map((e) => e.seq);
  assert.deepEqual(numbers, numbers.map((_, i) => numbers[0] + i));
  assert.ok(app.events.some((e) => e.payload.type === 'session_created'));
  app.close();
});

test('normal use works through the filter: list, start, type, read, close', async () => {
  assert.match(await rex(filtered, 'ls'), /work/);
  const made = await rex(filtered, 'api', 'call', '-s', 'work', 'session.new_block', JSON.stringify({
    flavor: 'com.superlogical.terminal.shell',
    options: { command: ['/bin/cat'], size: { columns: 80, rows: 24 } },
  }));
  const block = JSON.parse(made).block_id;
  await rex(filtered, 'send', '-b', block, 'typed through the filter');
  await new Promise((r) => setTimeout(r, 400));
  const screen = await rex(filtered, 'capture', '-b', block);
  assert.match(screen, /typed through the filter/);
  await rex(filtered, 'api', 'call', '-s', 'work', 'block.close', JSON.stringify({ block_id: block }));
});

test('a dishonest server gets nothing else through', () => {
  const rules = createRules();
  const from = (m) => rules.fromServer(typeof m === 'string' ? m : JSON.stringify(m));
  const event = (type, payload = {}, seq = 7) => ({ type: 'event', seq, payload: { type, payload } });

  // Other ways around the filter, unknown messages and unknown events.
  assert.equal(from({ type: 'welcome', protocol: 'rex.control.v1', carriers: [{ carrier: 'quic', port: 1 }] }).app.carriers, undefined);
  assert.deepEqual(from({ type: 'perform_now', action: 'x' }), {});
  assert.deepEqual(from({ type: 'response', id: 'never-asked', payload: { client_actions: [{ action: 'x' }] } }), {});
  assert.equal(from(event('some_future_event', { action: 'x' })).app.payload.type, 'event_dropped');
  for (const type of ['client_prompt_requested', 'client_call_requested', 'client_perform_requested']) {
    const out = from(event(type, { call_id: '1', action: 'x' }));
    assert.deepEqual([out.app.payload.type, out.app.seq, out.server.method], ['event_dropped', 7, 'client.reply']);
  }
  // A repeated name, which two JSON readers could understand differently, comes out only once.
  const twice = '{"type":"event","seq":1,"payload":{"type":"client_perform_requested","type":"session_created","payload":{}}}';
  assert.ok(!JSON.stringify(from(twice).app).includes('client_perform_requested'));

  // Actions attached to an answer, and shortcuts the app didn't define itself.
  rules.fromApp(JSON.stringify({ type: 'request', id: 'a', method: 'client.action', payload: {} }));
  assert.deepEqual(from({ type: 'response', id: 'a', seq: 1, payload: { client_actions: [{ action: 'x' }] } }).app.payload.client_actions, []);
  const mine = { keys: ['cmd+d'], action: 'pane.split', args: { direction: 'right' } };
  rules.fromApp(JSON.stringify({ type: 'request', id: 'k', method: 'client.keymap', payload: { defaults: [{ name: 'default', bindings: [mine] }] } }));
  const planted = { keys: ['cmd+d'], action: 'test.planted', source: 'default' };
  const forward = { keys: ['ctrl+g'], action: 'client.key.forward', source: 'init.lua:1' };
  const answer = from({ type: 'response', id: 'k', seq: 1, payload: { bindings: [planted, { ...mine, source: 'default' }, forward] } });
  assert.deepEqual(answer.app.payload.bindings.map((b) => b.action), ['pane.split', 'client.key.forward']);
});

test('it starts again after being killed, but never takes over a running one', async () => {
  const sock = `${dir}/again.sock`;
  const start = () => spawn(process.execPath, [filterPath, sock, '--unix', inner], { stdio: ['ignore', 'ignore', 'pipe'] });
  const firstLines = (child) => new Promise((r) => child.stderr.once('data', (x) => r(String(x))));
  const one = start();
  assert.match(await firstLines(one), /listening/);
  assert.match(await firstLines(start()), /EADDRINUSE|node:/);
  one.kill('SIGKILL');
  await new Promise((r) => one.once('exit', r));
  const two = start();
  assert.match(await firstLines(two), /listening/);
  assert.match(await rex(sock, 'ls'), /work/);
  two.kill();
});

test('the socket is only open to its owner, and a shared folder is refused', async () => {
  assert.equal(fs.statSync(filtered).mode & 0o777, 0o600);
  const open = fs.mkdtempSync(path.join(os.tmpdir(), 'open-'));
  fs.chmodSync(open, 0o755);
  await assert.rejects(startFilter(`${open}/x.sock`, () => {}), /chmod 700/);
  fs.rmdirSync(open);
});
