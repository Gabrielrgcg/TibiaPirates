import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openEventStream, SseParser } from '../src/event-stream.mjs';

async function endpoint(t, handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}
const until = async (check, ms = 2000) => { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) throw Error('timed out'); await new Promise(r => setTimeout(r, 10)); } };

test('cookie-bound local world streams can explicitly retain same-origin credentials',async()=>{
 let credentials;const stream=openEventStream('/world',{token:'test',credentials:'same-origin',fetchImpl:async(_url,options)=>{credentials=options.credentials;return new Response('{}',{status:403});}});
 try{await until(()=>credentials!==undefined);assert.equal(credentials,'same-origin');}finally{stream.close();}
});

test('a silent open stream becomes stale, aborts and reconnects with a fresh baseline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let requests=0,cancelled=0;const states=[],connection=[],signals=[];
  const fetchImpl=async(_url,{signal})=>{requests++;signals.push(signal);return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${requests}\n\n`));},cancel(){cancelled++;}}));};
  const stream=openEventStream('/events',{token:'test',fetchImpl,staleTimeoutMs:40,idleTimeoutMs:250,retryMs:10,onEvent:(e,d)=>states.push(d),onConnection:up=>connection.push(up)});
  t.after(()=>stream.close());await new Promise(setImmediate);assert.deepEqual(states,['1']);connection.length=0;
  t.mock.timers.tick(40);await new Promise(setImmediate);assert.deepEqual(connection,[false]);assert.equal(requests,1);assert.equal(signals[0].aborted,false);
  t.mock.timers.tick(210);await new Promise(setImmediate);assert.equal(signals[0].aborted,true);assert.equal(cancelled,1);
  t.mock.timers.tick(10);await new Promise(setImmediate);assert.deepEqual(states,['1','2']);assert.equal(connection.at(-1),true);
  stream.close();const count=requests;t.mock.timers.tick(1000);await new Promise(setImmediate);assert.equal(requests,count);
});

test('partial bytes and keepalive comments cannot keep a stale world connected',async t=>{
  let requests=0;
  const base=await endpoint(t,(req,res)=>{requests++;res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('event: snapshot\ndata: 1\n\n');const timer=setInterval(()=>res.write(': alive\n\ndata: {'),5);req.on('close',()=>clearInterval(timer));});
  const stream=openEventStream(base,{token:'test',staleTimeoutMs:15,idleTimeoutMs:50,retryMs:10});
  t.after(()=>stream.close());await until(()=>requests>=2);
});

test('closing before response headers suppresses late callbacks even if fetch ignores abort',async()=>{
  let complete,cancelled=false;const seen=[];
  const stream=openEventStream('/events',{token:'test',onEvent:()=>seen.push('event'),fetchImpl:()=>new Promise(resolve=>{complete=resolve;})});
  stream.close();complete({ok:true,status:200,body:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('event: snapshot\ndata: 1\n\n'));},cancel(){cancelled=true;}})});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(cancelled,true);assert.deepEqual(seen,[]);
});

test('the parser joins chunks, multi-line data and CRLF, and ignores comments', () => {
  const seen = [], parser = new SseParser((event, data) => seen.push([event, data]));
  parser.push('event: snap'); parser.push('shot\r\ndata: {"a":'); parser.push('1}\r\n\r\n: keepalive\n\n');
  parser.push('data: one\ndata: two\n\n');
  assert.deepEqual(seen, [['snapshot', '{"a":1}'], ['message', 'one\ntwo']]);
});

test('the stream sends the session in the Authorization header, never in the URL', async t => {
  const requests = [];
  const base = await endpoint(t, (req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('event: snapshot\ndata: {"n":1}\n\n');
  });
  const states = [], connection = [];
  const stream = openEventStream(base + '/api/events', { token: 'secret-token', onEvent: (e, d) => states.push([e, JSON.parse(d)]), onConnection: v => connection.push(v) });
  t.after(() => stream.close());
  await until(() => states.length === 1);
  assert.deepEqual(states, [['snapshot', { n: 1 }]]);
  assert.equal(requests[0].url, '/api/events'); assert.equal(requests[0].auth, 'Bearer secret-token');
  assert.ok(connection.includes(true));
});

test('a dropped stream reconnects and a refused session stops retrying', async t => {
  let count = 0;
  const base = await endpoint(t, (req, res) => {
    count++;
    if (count === 1) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end('event: snapshot\ndata: 1\n\n'); return; }
    if (count === 2) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('event: snapshot\ndata: 2\n\n'); setTimeout(() => res.destroy(), 20); return; }
    res.writeHead(401, { 'Content-Type': 'application/json' }); res.end('{"error":"Session expired."}');
  });
  const data = [], connection = []; let refused = null;
  const stream = openEventStream(base + '/api/events', { token: 't', retryMs: 20, onEvent: (e, d) => data.push(d), onConnection: v => connection.push(v), onRefused: status => { refused = status; } });
  t.after(() => stream.close());
  await until(() => refused !== null);
  assert.deepEqual(data, ['1', '2']); assert.equal(refused, 401); assert.equal(connection.at(-1), false);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(count, 3, 'no retries after the server refuses the session');
});

test('close() aborts the open stream and stops reconnecting', async t => {
  let count = 0, aborted = false;
  const base = await endpoint(t, (req, res) => { count++; req.on('close', () => { aborted = true; }); res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': open\n\n'); });
  const stream = openEventStream(base + '/api/events', { token: 't', retryMs: 10 });
  await until(() => count === 1);
  stream.close();
  await until(() => aborted);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(count, 1);
});

test('a completed fragmented snapshot marks the world connected and resets its stale timer',async t=>{
 const {fragmentSnapshot,SnapshotFragments}=await import('../src/lantern/snapshot-fragments.mjs');
 t.mock.timers.enable({apis:['setTimeout']});
 const packets=fragmentSnapshot('event: snapshot-keyframe\ndata: '+JSON.stringify('x'.repeat(30000))+'\n\n',1);
 const connections=[],states=[],frames=new SnapshotFragments((name,data)=>states.push(JSON.parse(data)));
 let feed;const body=new ReadableStream({start(c){feed=packet=>c.enqueue(new TextEncoder().encode(packet));}});
 const stream=openEventStream('/events',{fetchImpl:async()=>new Response(body),staleTimeoutMs:40,idleTimeoutMs:250,onEvent:(name,data)=>frames.receive(name,data),onConnection:up=>connections.push(up)});
 try{
  await new Promise(setImmediate);feed(packets[0]);await new Promise(setImmediate);assert.deepEqual(connections,[]);
  t.mock.timers.tick(30);for(const packet of packets.slice(1))feed(packet);await new Promise(setImmediate);
  assert.equal(states.length,1);assert.deepEqual(connections,[true]);
  t.mock.timers.tick(35);assert.deepEqual(connections,[true]);t.mock.timers.tick(5);assert.deepEqual(connections,[true,false]);
 }finally{stream.close();}
});
