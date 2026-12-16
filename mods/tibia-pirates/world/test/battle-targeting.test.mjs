import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldControls } from '../web/game-controls.mjs';
import { WorldPicker } from '../web/picking.mjs';
import { defaultControls, readControls, bindingAction } from '../web/controls.mjs';
import { Ray, Vector3, PerspectiveCamera } from '../../naval/vendor/three/three.module.min.js';

const player = { id: 'self', worldPosition: { x: 0, y: 0, z: 0 } };
const monster = (id, x, extra = {}) => ({ id, x, y: 0, z: 0, hp: 10, hostile: true, ...extra });
function controls(monsters) {
  const commands = [];
  const state = { self: { controls: {} }, monsters, crew: [player], ships: [] };
  const ui = Object.assign(Object.create(WorldControls.prototype), {
    getState: () => state, getActor: () => player, renderer: {}, config: defaultControls(),
    root: { querySelectorAll: () => [], querySelector: () => null }, keys: new Set(),
    enabled: () => true, dispatch: command => commands.push(command)
  });
  return { ui, state, commands };
}

test('Battle uses same-floor distance, inclusive range and stable ties', () => {
  const { ui, state } = controls([monster('edge', 8), monster('z', -3), monster('a', 3),
    monster('corner', 6, { y: 6 }), monster('upstairs', 1, { z: 1.855 }), monster('dead', 1, { hp: 0 })]);
  state.crew.push({ id: 'friend', hp: 10, worldPosition: { x: 1, y: 1, z: 0 } });
  assert.deepEqual(ui.nearbyTargets().map(t => t.id), ['friend', 'a', 'z', 'edge']);
  state.monsters.reverse();
  assert.deepEqual(ui.nearbyTargets().map(t => t.id), ['friend', 'a', 'z', 'edge']);
});

test('Tab attacks the closest hostile, never toggles off and ignores held keys, chat and dialogs', () => {
  const { ui, state, commands } = controls([monster('neutral', 0, { hostile: false }), monster('far', 5), monster('near', 2)]);
  state.crew.push({ id: 'player', hp: 10, worldPosition: { x: 1, y: 0, z: 0 } });
  const tab = (extra = {}) => ui.keyDown({ code: 'Tab', preventDefault() {}, ...extra });
  tab();
  tab({ repeat: true });
  state.self.controls.attackTarget = 'near';
  tab();
  state.monsters[1].x = 1;
  tab();
  tab({ target: { closest: () => ({}) } });
  ui.root.querySelector = () => ({});
  tab();
  ui.root.querySelector = () => null;
  state.monsters = [];
  tab();
  assert.deepEqual(commands, ['near','near','far'].map(targetId => ({ action: 'attack', targetId })));
});

test('migrating old profiles transfers only the default Tab and retains custom controls', () => {
  const old = defaultControls();
  old.version = 1;
  for (const profile of [old.p45, old.third]) delete profile.attackClosest;
  old.p45.nextTarget = ['Tab'];
  old.third.nextTarget = ['KeyH'];
  old.third.interact = ['Tab'];
  old.sensitivity = 2;
  const config = readControls(old);
  assert.equal(bindingAction(config, 'p45', { code: 'Tab' }), 'attackClosest');
  assert.equal(bindingAction(config, 'third', { code: 'KeyH' }), 'nextTarget');
  assert.equal(bindingAction(config, 'third', { code: 'Tab' }), 'interact');
  assert.equal(config.sensitivity, 2);
});

test('P45 attack tolerance uses opaque pixels and respects direct hits and foreground covers', () => {
  const pixels = new Uint8ClampedArray(9 * 9 * 4);
  pixels[(4 * 9 + 4) * 4 + 3] = 255;
  const image = { width: 9, height: 9, getContext: () => ({ getImageData: () => ({ data: pixels }) }) };
  const frame = { image, x: 4, y: 4 };
  const renderer = { landClient: {}, camera: { zoom: 1 }, unit: 32, project: (x,y) => ({x,y}), unproject: (x,y) => ({x,y}) };
  const picker = new WorldPicker(renderer, { appearance: { native: { latest: new Map([['rat',frame]]) } } });
  picker.actor = player;
  const rat = { kind: 'creature', id: 'rat', point: { x: 10, y: 10, z: 0 } };
  picker.entries = [rat];
  picker.surfaceAt = () => null;
  assert.equal(picker.pick(16,10), null);
  assert.equal(picker.pick(16,10,true)?.id, 'rat');
  assert.equal(picker.pick(18,10,true), null);
  picker.entries.push({ ...rat, id: 'second', point: { x: 17, y: 10, z: 0 } });
  picker.appearance.native.latest.set('second',frame);
  assert.equal(picker.pick(15,10,true)?.id, 'second');
  picker.entries.pop();
  picker.entries.push({kind:'container', id:'loot', point:{x:16,y:10,z:0}});
  picker.cache = null;
  assert.equal(picker.pick(16,10,true)?.id, 'loot');
  picker.entries.pop();
  renderer.landClient.world = { ray: () => ({t:.5, id:'wall'}) };
  picker.cache = null;
  assert.equal(picker.pick(16,10,true), null);
});

test('3D attack padding stays six screen pixels and respects blockers in front of the creature', () => {
  const view = {
    camera: new PerspectiveCamera(), crews: new Map([['rat',{visible:true}]]),
    project: p => ({x: 200 + 32*p.x, y: 200 - 32*p.z}),
    ray: (x,y) => ({ray: new Ray(new Vector3((x-200)/32,(200-y)/32,10), new Vector3(0,0,-1))}),
    pick: () => null
  };
  const pixels = new Uint8ClampedArray(8*24*4).fill(255);
  const image = { width:8, height:24, getContext:()=>({getImageData:()=>({data:pixels})}) };
  const appearance = { native: {latest:new Map([['rat',{image,x:1,y:24}]])} };
  const picker = new WorldPicker({perspectiveActive:true, perspective:view, landClient:{}}, {appearance});
  picker.entries = [{ id:'rat', kind:'creature', point:{x:0,y:0,z:0} }];
  picker.surfaceAt = () => null;
  assert.equal(picker.pick(213,180,true)?.id,'rat');
  assert.equal(picker.pick(213,180),null);
  assert.equal(picker.pick(214,180,true),null);
  view.pick = () => ({type:'wall',point:{x:.35,y:-5,z:1}});
  picker.cache = null;
  assert.equal(picker.pick(213,180,true),null);
});
