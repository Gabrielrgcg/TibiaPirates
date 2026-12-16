import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {preserveCampGames} from '../../legacy-games.mjs';

test('hosted Camp and account Games retain their respective routes', async t => {
  const known = 'a'.repeat(32);
  const old = 'b'.repeat(32);
  const camp = {server: createServer((req, res) => res.end('camp:' + req.url))};
  const app = {
    authority: {records: new Map([[known, {}]])},
    server: createServer((req, res) => res.end('world:' + req.url))
  };
  preserveCampGames(app, camp);
  await new Promise(ok => app.server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => app.server.close(ok)));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const read = async (path, cookie) => (await fetch(base + path, {
    headers: cookie === undefined ? {} : {Cookie: cookie}
  })).text();

  for (const prefix of ['', '/pirates']) {
    assert.equal(await read(prefix + '/matches/' + old + '/api/session'), 'camp:/matches/' + old + '/api/session');
    assert.equal(await read(prefix + '/matches/' + known + '/api/session'), 'world:' + prefix + '/matches/' + known + '/api/session');
    assert.equal(await read(prefix + '/profile'), 'camp:/profile');
    assert.equal(await read(prefix + '/health'), 'camp:/health');
    assert.equal(await read(prefix + '/arcade/api/session'), 'camp:/arcade/api/session');
    // The edge forwards an empty game cookie when the browser has none.
    assert.equal(await read(prefix + '/arcade/api/session', 'tw_pirates_game='), 'camp:/arcade/api/session');
    assert.equal(await read(prefix + '/arcade/api/session', 'tw_pirates_game=' + 'f'.repeat(64)), 'world:' + prefix + '/arcade/api/session');
  }
  assert.equal(await read('/world/api/command'), 'world:/world/api/command');
});
