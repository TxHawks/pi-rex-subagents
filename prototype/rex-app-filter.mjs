#!/usr/bin/env node
// PROTOTYPE, not production code.
//
// Sits on the Mac between the Rex app and a rex server that sandboxed code controls.
// The app connects to this filter's socket file, so its "Remote Control" setting can stay on:
// requests from the container that ask the app to do something never reach it.
//
//   node rex-app-filter.mjs <listen.sock> --unix <server.sock>
//   node rex-app-filter.mjs <listen.sock> -- podman exec -i pi-box socat - UNIX-CONNECT:<server.sock>
//
// Everything the server sends on the control connection is parsed and written again from known
// fields. Anything not on a list below is withheld. Based on the server's own guide, API revision 69.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Duplex } from 'node:stream';
import { randomBytes } from 'node:crypto';

const MAX_MESSAGE = 1024 * 1024;

// Server-wide events the app may receive. The three `client_*_requested` events are left out on purpose.
const EVENTS = new Set(
  `block_creators_changed client_changed client_joined client_left client_performed client_prompt_ended
   client_script_events_dropped event_dropped hosts_changed keymap_changed network_plugins_changed
   plugins_changed session_created session_destroyed session_moved tailscale_status_changed session_event`
    .split(/\s+/),
);
// Events that ask the app to do something. The server is told "refused", so the asker isn't left waiting.
const ASKS = new Set(['client_perform_requested', 'client_prompt_requested', 'client_call_requested']);

// --- WebSocket frames -------------------------------------------------------------------------

export function encodeFrame(opcode, payload, { mask = false } = {}) {
  const n = payload.length;
  const head = n < 126 ? Buffer.alloc(2) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  head[0] = 0x80 | opcode;
  if (n < 126) head[1] = n;
  else if (n < 65536) (head[1] = 126), head.writeUInt16BE(n, 2);
  else (head[1] = 127), head.writeBigUInt64BE(BigInt(n), 2);
  if (!mask) return Buffer.concat([head, payload]);
  head[1] |= 0x80;
  const key = randomBytes(4);
  const out = Buffer.from(payload);
  for (let i = 0; i < out.length; i++) out[i] ^= key[i & 3];
  return Buffer.concat([head, key, out]);
}

// Calls onMessage(opcode, payload) for each whole message. Throws on anything unexpected.
export function frameReader(onMessage) {
  let buf = Buffer.alloc(0);
  let parts = [];
  let partsSize = 0;
  let partsOpcode = 0;
  return (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (buf.length < 2) return;
      if (buf[0] & 0x70) throw new Error('compressed or reserved frame');
      const fin = buf[0] & 0x80;
      const opcode = buf[0] & 0x0f;
      const masked = buf[1] & 0x80;
      let size = buf[1] & 0x7f;
      let at = 2;
      if (size === 126) {
        if (buf.length < 4) return;
        size = buf.readUInt16BE(2);
        at = 4;
      } else if (size === 127) {
        if (buf.length < 10) return;
        size = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      if (size > MAX_MESSAGE) throw new Error('message too large');
      const key = masked ? buf.subarray(at, at + 4) : null;
      if (masked) at += 4;
      if (buf.length < at + size) return;
      const payload = Buffer.from(buf.subarray(at, at + size));
      if (key) for (let i = 0; i < size; i++) payload[i] ^= key[i & 3];
      buf = buf.subarray(at + size);
      if (opcode >= 8) {
        onMessage(opcode, payload);
        continue;
      }
      if (opcode === 0 ? !parts.length : parts.length) throw new Error('bad fragment');
      if (opcode) partsOpcode = opcode;
      parts.push(payload);
      partsSize += size;
      if (partsSize > MAX_MESSAGE) throw new Error('message too large');
      if (!fin) continue;
      const whole = Buffer.concat(parts);
      parts = [];
      partsSize = 0;
      onMessage(partsOpcode, whole);
    }
  };
}

// --- The rules --------------------------------------------------------------------------------

const pick = (from, keys) => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));

const sameBinding = (a, b) =>
  ['keys', 'action', 'args', 'mode'].every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));

// A keymap from the container may only repeat the app's own shortcuts, send a key to the container,
// or name a key that the container's server handles itself.
function cleanKeymap(result, request) {
  const own = [...(request?.defaults ?? []), ...(request?.overrides ?? [])].flatMap((l) => l?.bindings ?? []);
  return {
    ...result,
    bindings: (result.bindings ?? []).filter(
      (b) => b.block_type || b.action === 'client.key.forward' || own.some((o) => sameBinding(o, b)),
    ),
  };
}

export function createRules({ log = () => {} } = {}) {
  const waiting = new Map(); // id of each request from the app -> { method, payload }
  const ours = new Set(); // ids of our own refusals
  let count = 0;

  return {
    fromApp(text) {
      const m = JSON.parse(text);
      if (m.type === 'request') {
        const keep = m.method === 'client.keymap' ? m.payload : undefined;
        waiting.set(m.id, { method: m.method, payload: keep });
      }
    },
    // Returns { app, server }: what to pass on to the app, and what to answer the server.
    fromServer(text) {
      const m = JSON.parse(text);
      if (m.type === 'welcome') {
        // `carriers` offers other ways to reach the server, which would go around this filter.
        const keys = ['type', 'protocol', 'limits', 'client', 'features'];
        return { app: pick(m, [...keys, 'api_revision', 'api_server_revision', 'api_min_revision']) };
      }
      if (m.type === 'response') {
        if (ours.delete(m.id)) return {};
        const request = waiting.get(m.id);
        if (!request) return log('withheld a response nobody asked for'), {};
        waiting.delete(m.id);
        const app = pick(m, ['type', 'id', 'seq', 'payload', 'error', 'issued_tickets']);
        if (app.payload && request.method === 'client.keymap') app.payload = cleanKeymap(app.payload, request.payload);
        if (app.payload?.client_actions?.length) {
          log(`withheld ${app.payload.client_actions.length} action(s) in the answer to ${request.method}`);
          app.payload = { ...app.payload, client_actions: [] };
        }
        return { app };
      }
      if (m.type !== 'event') return log(`withheld a message of type ${JSON.stringify(m.type)}`), {};

      const type = m.payload?.type;
      const inner = m.payload?.payload;
      if (EVENTS.has(type)) return { app: { type: 'event', seq: m.seq, payload: { type, payload: inner } } };

      log(`withheld ${type}${inner?.action ? ` (${inner.action})` : ''}`);
      // Events are numbered without gaps, so put the documented placeholder in its place.
      const dropped = { event_type: String(type), size: Buffer.byteLength(text) };
      const app = { type: 'event', seq: m.seq, payload: { type: 'event_dropped', payload: dropped } };
      if (!ASKS.has(type)) return { app };
      const id = `rex-app-filter-${++count}`;
      ours.add(id);
      const error = { code: 'refused', message: 'Blocked: this server may not control the app.' };
      const payload = { call_id: String(inner?.call_id), error };
      return { app, server: { type: 'request', id, method: 'client.reply', payload } };
    },
  };
}

// --- The proxy --------------------------------------------------------------------------------

function readHead(stream, onHead) {
  let buf = Buffer.alloc(0);
  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const end = buf.indexOf('\r\n\r\n');
    if (end < 0) return buf.length > 65536 ? stream.destroy() : undefined;
    stream.off('data', onData);
    stream.pause();
    onHead(buf.subarray(0, end).toString('latin1').split('\r\n'), buf.subarray(end + 4));
  };
  stream.on('data', onData);
}

function handle(app, connect, log) {
  let server;
  const stop = (why) => {
    if (why && why.name !== 'AbortError') log(`closed a connection: ${why.message ?? why}`);
    app.destroy();
    server?.destroy();
  };
  app.on('error', stop);
  app.on('close', () => server?.destroy());

  readHead(app, ([first, ...headers], rest) => {
    const target = first.split(' ')[1]?.split('?')[0];
    const control = target === '/api/control';
    // Without compression, every message can be read here. The server works with or without it.
    const kept = headers.filter((h) => !/^sec-websocket-extensions:/i.test(h));
    const upgrade = kept.some((h) => /^upgrade:\s*websocket/i.test(h));
    if (control && !upgrade) return stop('control request without an upgrade');
    const head = upgrade ? kept : [...kept.filter((h) => !/^connection:/i.test(h)), 'Connection: close'];

    server = connect();
    server.on('error', stop);
    server.on('close', () => app.end());
    server.write([first, ...head].join('\r\n') + '\r\n\r\n');

    if (!control) {
      // Terminal output and the server's documentation pass through unchanged.
      if (rest.length) server.write(rest);
      app.pipe(server);
      server.pipe(app);
      return;
    }

    readHead(server, (answer, serverRest) => {
      app.write(answer.join('\r\n') + '\r\n\r\n');
      if (!/^HTTP\/1\.1 101/.test(answer[0])) return stop(`server answered ${answer[0]}`);
      if (answer.some((h) => /^sec-websocket-extensions:/i.test(h))) return stop('server insisted on compression');

      const rules = createRules({ log });
      const guard = (read) => (chunk) => {
        try {
          read(chunk);
        } catch (error) {
          stop(error); // Unreadable input is never passed on.
        }
      };
      const send = (stream, message, mask) =>
        stream.write(encodeFrame(1, Buffer.from(JSON.stringify(message)), { mask }));

      const fromApp = guard(
        frameReader((opcode, payload) => {
          if (opcode === 1) rules.fromApp(payload.toString());
          server.write(encodeFrame(opcode, payload, { mask: true }));
        }),
      );
      const fromServer = guard(
        frameReader((opcode, payload) => {
          if (opcode >= 8) return app.write(encodeFrame(opcode, payload));
          if (opcode !== 1) throw new Error('binary message on the control connection');
          const out = rules.fromServer(payload.toString());
          if (out.app) send(app, out.app, false);
          if (out.server) send(server, out.server, true);
        }),
      );
      app.on('data', fromApp);
      server.on('data', fromServer);
      if (rest.length) fromApp(rest);
      if (serverRest.length) fromServer(serverRest);
      app.resume();
      server.resume();
    });
    server.resume();
  });
}

// A killed filter leaves its socket file behind. Remove it, but only if nothing answers on it.
async function removeStaleSocket(listen) {
  if (!fs.lstatSync(listen, { throwIfNoEntry: false })?.isSocket()) return;
  const code = await new Promise((resolve) => {
    const probe = net.connect(listen, () => (probe.destroy(), resolve('IN_USE')));
    probe.on('error', (error) => resolve(error.code));
  });
  if (code === 'ECONNREFUSED') fs.unlinkSync(listen);
}

export async function startFilter(listen, connect, log = (line) => console.error(line)) {
  const folder = path.dirname(listen);
  if (fs.statSync(folder).mode & 0o077) throw new Error(`${folder} must be readable only by you (chmod 700)`);
  await removeStaleSocket(listen);
  const server = net.createServer((app) => handle(app, connect, log));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listen, () => {
      fs.chmodSync(listen, 0o600);
      resolve(server);
    });
  });
}

function throughCommand([command, ...args]) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const stream = Duplex.from({ writable: child.stdin, readable: child.stdout });
  child.on('error', (error) => stream.destroy(error));
  // Closing stdin lets the far end of `podman exec` stop too. Killing it at once would leave that running.
  stream.on('close', () => {
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 2000);
    child.once('exit', () => clearTimeout(timer));
  });
  return stream;
}

if (process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href) {
  const [listen, kind, ...rest] = process.argv.slice(2);
  if (!listen || !['--unix', '--'].includes(kind) || !rest.length) {
    console.error('usage: rex-app-filter.mjs <listen.sock> (--unix <server.sock> | -- <command> [args...])');
    process.exit(2);
  }
  const connect = kind === '--unix' ? () => net.connect(rest[0]) : () => throughCommand(rest);
  await startFilter(path.resolve(listen), connect);
  console.error(`listening on ${listen}`);
}
