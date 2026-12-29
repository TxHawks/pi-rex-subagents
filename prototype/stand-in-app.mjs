import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { encodeFrame, frameReader } from './rex-app-filter.mjs';

// A minimal client that behaves like the app: it lists its actions and performs whatever it is asked.
export async function standIn(socket, name, { compress = false } = {}) {
  const stream = net.connect(socket);
  const performed = [];
  const events = [];
  const waiting = new Map();
  let next = 0;
  const send = (m) => stream.write(encodeFrame(1, Buffer.from(JSON.stringify(m)), { mask: true }));
  const call = (method, payload) =>
    new Promise((resolve) => {
      const id = String(++next);
      waiting.set(id, resolve);
      send({ type: 'request', id, method, payload });
    });
  const client = await new Promise((resolve, reject) => {
    stream.on('error', reject);
    const read = frameReader((opcode, payload) => {
      if (opcode !== 1) return;
      const m = JSON.parse(payload.toString());
      if (m.type === 'welcome') return resolve(m.client);
      if (m.type === 'response') return waiting.get(m.id)?.(m);
      events.push(m);
      if (m.payload.type !== 'client_perform_requested') return;
      performed.push(m.payload.payload.action);
      call('client.reply', { call_id: m.payload.payload.call_id, result: null });
    });
    let head = Buffer.alloc(0);
    stream.on('data', function onHead(chunk) {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      stream.off('data', onHead);
      stream.on('data', read);
      send({ type: 'hello', api_revision: 69, client: { kind: 'app', platform: 'macos', name } });
      if (head.length > end + 4) read(head.subarray(end + 4));
    });
    stream.write(
      'GET /api/control HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n` +
        (compress ? 'Sec-WebSocket-Extensions: permessage-deflate\r\n' : '') +
        'Sec-WebSocket-Protocol: rex.control.v1\r\n\r\n',
    );
  });
  await call('session.attach_all', { event_scope: 'all' });
  const actions = ['test.harmless', 'client.url.open'].map((name) => ({ name, kind: 'client', title: name }));
  const keymap = await call('client.keymap', { actions });
  return { id: client.id, call, events, performed, keymap, close: () => stream.destroy() };
}
