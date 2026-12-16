import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraController } from '../src/camera.mjs';
import { PresentationSettings } from '../src/presentation-settings.mjs';

test('world lighting accepts a saved boolean and rejects malformed preferences',()=>{
 const s=new PresentationSettings({worldLighting:false});
 assert.equal(s.value.worldLighting,false);s.update({worldLighting:'on'});assert.equal(s.value.worldLighting,false);
 s.update({worldLighting:true});assert.equal(s.value.worldLighting,true);
});

test('presentation preferences validate values without changing simulation or visibility distance', () => {
  const settings = new PresentationSettings({ quality: 'low', fov: 500, sensitivity: -2, invertY: true });
  assert.equal(settings.value.fov, 100);
  assert.equal(settings.value.sensitivity, .25);
  assert.equal(settings.value.invertY, true);
  assert.equal(settings.pixelRatio(2), .75);
  assert.equal(settings.value.quality, 'low');
  assert.throws(() => settings.update({ quality: 'invalid' }), /quality/i);
});

test('adaptive resolution uses sustained frame pressure and recovers slowly', () => {
  const settings = new PresentationSettings({ adaptive: true });
  for (let i = 0; i < 180; i++) settings.observe(45, 1 / 60);
  const reduced = settings.scale;
  assert.ok(reduced < 1);
  settings.observe(5, 1 / 60);
  assert.equal(settings.scale, reduced);
  for (let i = 0; i < 900; i++) settings.observe(5, 1 / 60);
  assert.ok(settings.scale > reduced);
});

test('camera sensitivity, inversion and optional throw tracking are presentation only', () => {
  const c = new CameraController();
  c.configure({ sensitivity: 2, invertY: true, cinematic: false });
  c.select('third', 0); const pitch = c.pitches.third, yaw = c.yaw;
  c.look(10, 10);
  assert.equal(c.yaw, yaw-.08);
  assert.ok(c.pitches.third < pitch);
  c.observe({ id: 'v', phase: 'live', actor: { krakenMotion: { id: 'grab', kind: 'carried' } } }, 1);
  assert.ok(c.ragdollReturn);
  assert.equal(c.trackShip({kind:'thrown'},{x:10,y:0,z:8},{x:0,y:0,z:1},.05),false);
});
