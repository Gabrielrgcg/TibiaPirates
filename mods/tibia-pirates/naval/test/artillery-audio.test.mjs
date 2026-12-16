import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {CUES} from '../src/audio-catalog.mjs';
import {synthesize} from '../scripts/generate-audio.mjs';

test('cannon and mortar have distinct synthesized blasts',async()=>{
 for(const [id,radius,near,volume]of [['weapon.cannon',350,6,.38],['weapon.mortar',450,6,.4]]){
  const cue=CUES[id];assert.equal(cue.recipe,'cannon');
  assert.equal(cue.radius,radius);assert.equal(cue.near,near);assert.equal(cue.volume,volume);assert.equal(cue.propagation,true);
  const hashes=new Set();
  for(let take=0;take<3;take++){
   const rendered=synthesize(cue,take);hashes.add(createHash('sha256').update(rendered).digest('hex'));
   assert.equal(rendered.readUInt16LE(22),1);assert.equal(rendered.readUInt32LE(24),22050);
   assert.ok((rendered.length-44)/44100<=cue.duration);
   assert.equal(rendered.readInt16LE(44),0);assert.equal(rendered.readInt16LE(rendered.length-2),0);
  }
  assert.equal(hashes.size,3);
  assert.notDeepEqual(synthesize(cue,0),synthesize(CUES[id==='weapon.cannon'?'weapon.mortar':'weapon.cannon'],0));
 }
});
