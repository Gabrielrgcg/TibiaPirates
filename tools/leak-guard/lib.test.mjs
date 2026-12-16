import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectFile, ALLOWED_ASSETS as ALLOWED_FOR_TEST } from './lib.mjs';

const small = (s) => ({ size: Buffer.byteLength(s), head: Buffer.from(s) });

test('plain source files pass', () => {
  assert.deepEqual(inspectFile('client/modules/game_taskboard/taskboard.lua', small('local x = 1')), []);
});

test('CipSoft asset extensions are rejected wherever they are', () => {
  for (const p of ['assets/client/Tibia.spr', 'x/Tibia.dat', 'assets/client/860/Tibia.pic', 'maps/rook.otbm', 'data/items/items.otb', 'Tibia.pic']) {
    assert.ok(inspectFile(p, small('x')).some((v) => v.rule === 'ip-asset-extension'), p);
  }
});

test('extension check is case-insensitive', () => {
  assert.ok(inspectFile('TIBIA.SPR', small('x')).length > 0);
});

test('secret files are rejected but .env.example is allowed', () => {
  assert.ok(inspectFile('.env', small('A=1')).some((v) => v.rule === 'secret-file'));
  assert.ok(inspectFile('deploy/.env.prod', small('A=1')).some((v) => v.rule === 'secret-file'));
  assert.ok(inspectFile('server/key.pem', small('x')).some((v) => v.rule === 'secret-file'));
  assert.deepEqual(inspectFile('.env.example', small('A=')), []);
});

test('private key material is detected by content', () => {
  // Assembled at runtime so this test file itself doesn't trip the guard.
  const header = ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ');
  const v = inspectFile('notes.txt', small(`${header}\nabc`));
  assert.ok(v.some((x) => x.rule === 'private-key'));
});

test('OTBM and Tibia signatures are detected by content even when renamed', () => {
  const otbm = { size: 8, head: Buffer.from('OTBM\x00\x00\x00\x00', 'latin1') };
  assert.ok(inspectFile('fixture.bin', otbm).some((v) => v.rule === 'ip-asset-content'));
  const spr = Buffer.alloc(8); spr.writeUInt32LE(0x4c220594);
  assert.ok(inspectFile('fixture.bin', { size: 8, head: spr }).some((v) => v.rule === 'ip-asset-content'));
});

test('files over the size limit are flagged', () => {
  const v = inspectFile('video.mp4', { size: 6 * 1024 * 1024, head: Buffer.alloc(4, 1) });
  assert.ok(v.some((x) => x.rule === 'large-file'));
});

test('no private client or local save can ship in the standalone repository',()=>{
  for(const file of ['assets/client/860/Tibia.spr','assets/client/860/Tibia.dat','assets/client/860/background.png','world.sqlite','build/secret','local-secret'])assert.ok(inspectFile(file,{head:Buffer.alloc(4),size:4}).length);
});

test('the exception is exact: other paths and asset kinds are still rejected', () => {
  const spr = Buffer.alloc(8); spr.writeUInt32LE(0x4c220594);
  for (const p of ['assets/client/Tibia.spr', 'x/assets/client/860/Tibia.spr', 'assets/client/860/tibia.spr',
    'assets/client/860/Tibia.spr.bak', 'assets/map/source/world.otbm']) {
    assert.ok(inspectFile(p, { size: 8, head: spr }).length > 0, p);
  }
});

test('no client asset exemptions',()=>assert.equal(ALLOWED_FOR_TEST.size,0));

test('private libraries and machine settings stay out of the public snapshot even when force-added',()=>{
 for(const path of ['tibiacamp.json','mods/tibia-pirates/world/.generated/skin/data/ui.png','mods/tibia-pirates/world/web/assets/creatures/Rat-animated.glb','mods/tibia-pirates/naval/assets/outfits/128.glb','extra/assets/client/860/held-items/index.json','copy/assets/map/mainland/manifest.json']){
  assert.ok(inspectFile(path,{head:Buffer.alloc(4),size:4}).some(v=>v.rule==='private-data'),path);
 }
});
