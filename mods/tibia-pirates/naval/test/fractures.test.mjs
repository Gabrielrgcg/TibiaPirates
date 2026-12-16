import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fractureRecipes } from '../src/component-damage.mjs';
import { compileSurfaceModel, renderSurfaceModel } from '../src/surface-compat.mjs';
import { buildFractures } from '../scripts/build-fractures.mjs';
import { damageVariant } from '../src/damage-visuals.mjs';
test('every imported recipe, oar, chest, new cannon and generated variant has prepared closed cuts',async()=>{
  const base=JSON.parse(await readFile(new URL('../assets/models.json',import.meta.url),'utf8'));
  for(const key of [...Object.keys(base),'oar-small','oar-large','repair-chest','cannon-piercing','anchor-rope-windlass','anchor-chain-windlass']){
    const entry=fractureRecipes[key];assert.ok(entry,key);assert.ok(entry.fragments.length,key);assert.ok(entry.regions.length,key);
    assert.ok(entry.model.scene.parts.length<=128,'derived model remains editable within native Surface Creator limits: '+key);
    const covered=new Set(entry.regions.flatMap(r=>r.parts));assert.equal(covered.size,entry.model.scene.parts.length,key);
    for(const fragment of entry.fragments){assert.ok(fragment.parts.length);assert.ok(Object.values(fragment.pivot).every(Number.isFinite));}
    for(const p of entry.model.scene.parts)assert.ok(p.sx>0&&p.sy>0&&p.sz>0&&['Cube','Sphere','Cylinder'].includes(p.kind),key);
  }
  assert.equal(fractureRecipes.deck,undefined);await buildFractures(true);
});
test('prepared cannon and broken variant compile at fractional rotations without clipping',()=>{
  for(const recipe of [fractureRecipes['cannon-piercing'].model,damageVariant('cannon-piercing',['cannon'])]){
    assert.ok(recipe.scene.parts.length,'broken cannon keeps its carriage remnant');
    const result=renderSurfaceModel(compileSurfaceModel(recipe),37.43);assert.equal(result.clipped,false);assert.ok(result.pixels.some(p=>p));
  }
});
test('authoring cuts preserve primitive volume and native cannon source contains grouped pieces',async()=>{
  const originals={...JSON.parse(await readFile(new URL('../assets/models.json',import.meta.url),'utf8')),
    ...JSON.parse(await readFile(new URL('../assets/damage/models.json',import.meta.url),'utf8'))};
  const volume=m=>m.scene.parts.reduce((sum,p)=>sum+p.sx*p.sy*p.sz*(p.kind==='Sphere'?Math.PI/6:p.kind==='Cylinder'?Math.PI/4:1),0);
  for(const[key,model]of Object.entries(originals))assert.ok(Math.abs(volume(model)-volume(fractureRecipes[key].model))<1e-6,key);
  const source=await readFile(new URL('../assets/damage/sources/cannon-piercing.aseprite',import.meta.url));
  assert.equal(source.readUInt16LE(4),0xa5e0);assert.ok(source.includes(Buffer.from('Prepared fracture pieces')));
  for(const suffix of ['','-damaged','-broken'])assert.ok((await readFile(new URL(`../assets/damage/cannon-piercing${suffix}.png`,import.meta.url))).length>100);
});
