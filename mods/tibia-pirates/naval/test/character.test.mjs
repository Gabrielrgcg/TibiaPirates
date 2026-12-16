import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCharacter } from '../src/tibiaweb-character.mjs';
import { createShipWarsServer } from '../server.mjs';

const owned = { name: 'Logged In Knight', level: 42, outfit: { type: 139, head: 78, body: 69, legs: 58, feet: 76, addons: 3 } };
test('verified character normalization preserves colors and addons',()=>{
  const character=normalizeCharacter(owned,true);
  assert.equal(character.accountBound,true);assert.equal(character.outfit.looktype,139);
  assert.equal(character.outfit.addons,3);assert.equal(character.outfit.body,69);
});

test('authenticated entry cannot substitute a forged character and snapshots never contain the account session', async () => {
  const resolver=async request=>request.headers.authorization==='Bearer naval-ticket'
    ?{name:owned.name,character:normalizeCharacter(owned,true)}:null;
  const app = createShipWarsServer({ authenticate: resolver, matchOptions: { bots: false } }), address = await app.listen(0), base = `http://127.0.0.1:${address.port}`;
  const post = (path, payload, token) => fetch(base + '/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(payload) });
  try {
    assert.equal((await post('session', { characterName: owned.name })).status, 401);
    assert.equal((await post('session', { characterName: 'Someone Else' }, 'forged-ticket')).status, 401);
    const response = await post('session', { characterName: owned.name, name: 'Forged', character: { ...owned, name: 'Forged', outfit: { type: 128 } } }, 'naval-ticket');
    assert.equal(response.status, 201); const joined = await response.json(), actor = joined.state.crew.find(c => c.id === joined.seatId);
    assert.equal(actor.name, owned.name); assert.equal(actor.character.level, 42); assert.equal(actor.character.outfit.looktype, 139);
    await post('input', { sequence: 1, input: { outfit: 'sorcerer', character: { name: 'Forged' } } }, joined.token);
    assert.equal(app.match.crew.find(c => c.id === actor.id).character.outfit.looktype, 139);
    await post('restart', {}, joined.token);
    assert.equal(app.match.crew.find(c => c.id === actor.id).character.outfit.addons, 3);
    assert.ok(!JSON.stringify(app.match.snapshot()).includes('naval-ticket'));
  } finally { await app.close(); }
});

test('character normalization rejects invalid looks and bounds the native palette', () => {
  assert.equal(normalizeCharacter({ name: 'A', outfit: { type: Infinity } }), null);
  const value = normalizeCharacter({ ...owned, outfit: { ...owned.outfit, head: 999, addons: 255 } });
  assert.equal(value.outfit.head, 0); assert.equal(value.outfit.addons, 3); assert.equal(value.accountBound, false);
});

test('the local sprite endpoint supports bounded ranges without copying sprites into the module', async () => {
  const app = createShipWarsServer(), address = await app.listen(0), base = `http://127.0.0.1:${address.port}`;
  try {
    const response = await fetch(base + '/assets/tibiaweb/Tibia.spr', { headers: { Range: 'bytes=0-5' } });
    if (response.status === 404) return;
    assert.equal(response.status, 206); assert.equal((await response.arrayBuffer()).byteLength, 6);
    assert.match(response.headers.get('Content-Range'), /^bytes 0-5\//);
    assert.equal((await fetch(base + '/assets/tibiaweb/Tibia.spr', { headers: { Range: 'bytes=999999999999-' } })).status, 416);
  } finally { await app.close(); }
});
