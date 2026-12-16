import test from 'node:test';
import assert from 'node:assert/strict';
import {coastModelRecipe} from '../src/coast-model-recipe.mjs';
import {modelVolumes} from '../src/coast-world.mjs';
const faces=[11,57,103].map(value=>Uint8Array.from({length:4096},(_,i)=>i%4===3?255:value));
test('saved wall recipes reopen with the complete front texture on all vertical faces and unchanged dimensions',()=>{
 const original=faces.map(p=>[...p]);
 for(let model=0;model<22;model++){
  const saved=JSON.parse(JSON.stringify(coastModelRecipe(model,faces,'wall-'+model))),boxes=modelVolumes(model);
  assert.equal(saved.scene.parts.length,boxes.length);
  for(let i=0;i<boxes.length;i++){
   const p=saved.scene.parts[i],b=boxes[i];assert.equal(p.material.front,'face:1');assert.equal(p.material.side,p.material.front);assert.equal(p.material.top,'face:0');
   assert.equal(p.sx,(b[2]-b[0])*32);assert.equal(p.sy,(b[3]-b[1])*32);assert.equal(p.sz,(b[5]-b[4])*32);assert.deepEqual([p.rx,p.ry,p.rz],[0,0,0]);
  }
  const front=saved.scene.textures.find(t=>t.id==='face:1').image;
  assert.deepEqual(front,{width:32,height:32,runs:[1024,0xff393939]});
 }
 assert.deepEqual(faces.map(p=>[...p]),original);
});
test('saving floor and roof recipes retains their independent side and top textures',()=>{
 for(const model of [22,23])for(const p of coastModelRecipe(model,faces,'surface').scene.parts){assert.equal(p.material.side,'face:2');assert.equal(p.material.front,'face:1');assert.equal(p.material.top,'face:0');}
});
