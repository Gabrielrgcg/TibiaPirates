import test from 'node:test';
import assert from 'node:assert/strict';
import {mapFrame,translatePosition,STORY_FRAME,LEGACY_LANTERN_FRAME} from '../src/lantern/coordinates.mjs';
import {LanternStore} from '../src/lantern/store.mjs';
import {LanternWorld} from '../src/lantern/world.mjs';
import {lanternFixture} from './helpers/lantern.mjs';

const layout={version:2,sourceBounds:{x1:31940,y1:31520,z1:0,x2:33137,y2:32503,z2:15},origin:{x:64,y:1048}};
test('story and checkpoint coordinates follow the source map independently of export padding',()=>{
 const frame=mapFrame(layout),story={x:197.5,y:306.5,z:1.205},old={x:407.5,y:306.5,z:1.205};
 assert.deepEqual(translatePosition(story,STORY_FRAME,frame),{x:423.5,y:377.5,z:1.205});assert.deepEqual(translatePosition(old,LEGACY_LANTERN_FRAME,frame),{x:423.5,y:377.5,z:1.205});
 const cave={x:120,y:310,z:-12.795};assert.deepEqual(translatePosition(translatePosition(cave,LEGACY_LANTERN_FRAME,frame),frame,LEGACY_LANTERN_FRAME),cave);
 assert.throws(()=>mapFrame({...layout,origin:{x:Infinity,y:1}}));
});
test('legacy checkpoints migrate once without changing story, boat, supplies or receipts',()=>{
 const store=new LanternStore();try{store.complete('alice','mara');store.complete('alice','beach-planks');store.mutate('alice',p=>{p.position={x:205.5,y:277.5,z:1.205};p.collections=['keepsake'];p.contract={id:'lost-cargo',receipt:'private-test',collected:true};p.cargo=1;});
  const before=store.load('alice'),receipts=store.db.prepare('SELECT * FROM lantern_receipts').all(),after=store.reframePosition('alice',mapFrame(layout));assert.deepEqual(after.position,{x:221.5,y:348.5,z:1.205});
  for(const key of Object.keys(before).filter(k=>!['position','revision'].includes(k)))assert.deepEqual(after[key],before[key],key);assert.deepEqual(store.db.prepare('SELECT * FROM lantern_receipts').all(),receipts);
  assert.deepEqual(store.reframePosition('alice',mapFrame(layout)),after);assert.equal(store.reframePosition('new',mapFrame(layout)).revision,0);assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM lantern_captains').get().n,1);
 }finally{store.close();}
});
test('joining restores a shifted checkpoint and subsequent saves record its coordinate frame',()=>{
 const store=new LanternStore();try{const atlas=lanternFixture();atlas.layout=layout;store.mutate('alice',p=>{p.position={x:205.5,y:277.5,z:1.205};});const world=new LanternWorld({store,atlas}),actor=world.join('p',{profileId:'alice'});assert.deepEqual(world.point(actor),{x:221.5,y:348.5,z:1.205});world.saveActor(actor);assert.deepEqual(store.load('alice').positionFrame,mapFrame(layout));world.leave('p');const again=world.join('q',{profileId:'alice'});assert.deepEqual(world.point(again),{x:221.5,y:348.5,z:1.205});}finally{store.close();}
});

test('cave checkpoints retain their floor through migration, saving and reconnect',()=>{
 const store=new LanternStore();try{
  const atlas=lanternFixture();atlas.layout=layout;const z=1.205-1.75;
  atlas.geometry.install('7:10',{surfaces:[[224,320,32,32,1.205,0,0,0,0,7],[224,320,32,32,z,0,0,0,0,8]],solids:[],doors:[]});
  store.mutate('caver',p=>{p.position={x:210,y:280,z};});const world=new LanternWorld({store,atlas}),actor=world.join('c',{profileId:'caver'});
  assert.deepEqual(world.point(actor),{x:226,y:351,z});assert.equal(actor.groundSurface.floor,8);assert.equal(actor.water,null);
  world.saveActor(actor);world.leave('c');const again=world.join('d',{profileId:'caver'});assert.deepEqual(world.point(again),{x:226,y:351,z});assert.equal(again.groundSurface.floor,8);
 }finally{store.close();}
});
