import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import models from '../assets/ship-construction/models.json' with {type:'json'};
import provenance from '../assets/ship-construction/provenance.json' with {type:'json'};
import {compileSurfaceModel,renderSurfaceModel} from '../src/surface-compat.mjs';

test('the native construction kit retains all editable sources, hashes, IDs and hardware pairs',()=>{
 assert.equal(Object.keys(models).length,33);
 for(const [file,hash]of Object.entries(provenance.files))assert.equal(createHash('sha256').update(readFileSync(new URL('../assets/ship-construction/'+file,import.meta.url))).digest('hex'),hash,file);
 for(const [id,model]of Object.entries(models)){
  assert.ok(model.scene.parts.length<=128,id);assert.equal(new Set(model.scene.parts.map(p=>p.id)).size,model.scene.parts.length,id);
  assert.ok(model.width<=512&&model.height<=512,id);
 }
 for(const [open,folded]of [['lateen-short','lateen-short-folded'],['lateen-tall','lateen-tall-folded'],...['lateen','square'].flatMap(shape=>['caravel','large'].map(size=>[`${shape}-${size}-open`,`${shape}-${size}-folded`]))]){
  const hardware=m=>m.scene.parts.filter(p=>!['cloth','ties'].includes(p.group));
  assert.deepEqual(hardware(models['construction-'+open]),hardware(models['construction-'+folded]),open);
 }
});
test('all 24 headings of every imported model stay inside the native canvas with eight border pixels',()=>{
 for(const [id,model]of Object.entries(models)){
  const compiled=compileSurfaceModel(model);
  for(let angle=0;angle<360;angle+=15){
   const raster=renderSurfaceModel(compiled,angle);assert.equal(raster.clipped,false,id+' '+angle);
   let border=Infinity;
   for(let y=0;y<raster.height;y++)for(let x=0;x<raster.width;x++)if(raster.pixels[(y*raster.width+x)*4+3])border=Math.min(border,x,y,raster.width-1-x,raster.height-1-y);
   assert.ok(border>=8,`${id} at ${angle}: border ${border}`);
  }
 }
});
test('the targeted native subtraction actually cuts the triangular bow filler',()=>{
 const model=models['construction-deck-triangle'],full={...model,scene:{...model.scene,parts:model.scene.parts.filter(p=>p.operation!=='Subtract')}};
 const count=m=>renderSurfaceModel(compileSurfaceModel(m),0).pixels.filter((v,i)=>i%4===3&&v>0).length;
 assert.ok(count(model)<count(full)*.7);assert.ok(count(model)>count(full)*.3);
});
