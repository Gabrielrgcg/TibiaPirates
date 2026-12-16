import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { HttpShipWarsTransport } from '../src/avatar-client.mjs';
import { HttpFishingTransport } from '../../fishing/src/client.mjs';

async function endpoint(t, handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}

for (const Transport of [HttpShipWarsTransport, HttpFishingTransport]) test(`${Transport.name} permits retrying a failed hero entry with its scoped ticket`, async t => {
  const headers = [];
  const base = await endpoint(t, (req, res) => {
    headers.push(req.headers.authorization); res.setHeader('Content-Type', 'application/json');
    res.writeHead(headers.length === 1 ? 503 : 200); res.end(headers.length === 1 ? '{"error":"Try boarding again."}' : '{"token":"mode-session"}');
  });
  const transport = new Transport(base, { accountToken: 'scoped-ticket' });
  await assert.rejects(transport.connect({ heroId: 'corsair' }), /Try boarding again/);
  assert.equal(transport.accountToken, 'scoped-ticket');
  await transport.connect({ heroId: 'marauder' });
  assert.deepEqual(headers, ['Bearer scoped-ticket', 'Bearer scoped-ticket']);
  assert.equal(transport.accountToken, null); assert.equal(transport.token, 'mode-session');
  transport.token = null; transport.dispose();
});

test('a stalled input expires and later movement commands can be sent again', async t => {
  const base = await endpoint(t, async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    // An aborted cold connection may never arrive; identify the stalled command by sequence.
    if (JSON.parse(body).sequence === 1) return;
    res.setHeader('Content-Type', 'application/json'); res.end('{"ok":true}');
  });
  const transport = new HttpShipWarsTransport(base, { requestTimeout: 80 });
  await assert.rejects(transport.input({ moveX: 1 }), error=>{
    assert.match(error.message,/timed out.*automatically/i);assert.equal(error.code,'GAME_RESPONSE_TIMEOUT');assert.equal(error.operation,'input');return true;
  });
  assert.equal(transport.requests.size, 0);
  transport.requestTimeout = 3000;
  assert.deepEqual(await transport.input({ moveY: 1 }), { ok: true });
  assert.equal(transport.sequence, 2);
});

test('the timeout also covers a stalled response body', async t => {
  const base = await endpoint(t, (req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{'); });
  const transport = new HttpShipWarsTransport(base, { requestTimeout: 80 });
  await assert.rejects(transport.input({}), error => /abort|timed out/i.test(error.message));
  assert.equal(transport.requests.size, 0);
});

test('leaving cancels pending commands and closes the state stream', async t => {
  const base = await endpoint(t, () => {});
  const transport = new HttpShipWarsTransport(base);
  let closed = false; transport.events = { close() { closed = true; } };
  const request = transport.input({ moveX: 1 });
  transport.dispose();
  await assert.rejects(request, error => error.name === 'AbortError');
  assert.equal(closed, true); assert.equal(transport.requests.size, 0);
});

test('the state stream sends the session as a header, not in the URL (L1)', async t => {
  const seen = [];
  const base = await endpoint(t, (req, res) => { seen.push([req.url, req.headers.authorization]); res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('event: snapshot\ndata: {"phase":"live"}\n\n'); });
  const transport = new HttpShipWarsTransport(base); transport.token = 'stream-token';
  t.after(() => { transport.token = null; transport.dispose(); });
  const state = await new Promise(resolve => transport.subscribe(resolve));
  assert.deepEqual(state, { phase: 'live' });
  assert.deepEqual(seen[0], ['/api/events', 'Bearer stream-token']);
});
