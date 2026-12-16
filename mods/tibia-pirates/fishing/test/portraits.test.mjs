import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {portraitRecipe} from '../../naval/src/creature-portraits.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {chestRecipe} from '../src/chest-reveal.mjs';

test('all twenty side profiles retain source recipes, remain visible and fit the portrait',()=>{
 const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url))),before=JSON.stringify(models);
 for(const [id,source]of Object.entries(models)){
  const model=portraitRecipe(source);assert.equal(model.options.camera,'Front');
  const frame=renderSurfaceModel(compileSurfaceModel(model),0);assert.equal(frame.clipped,false,id);
  assert.ok(frame.pixels.some((v,i)=>i%4===3&&v>0),id+' should have visible pixels');
 }
 assert.equal(JSON.stringify(models),before,'original models stay intact');
});
test('original chest opens at its hinge without changing the authored source',()=>{
 const source=JSON.parse(readFileSync(new URL('../../naval/assets/damage/sources/treasure-chest-model.json',import.meta.url))),before=JSON.stringify(source);
 const closed=renderSurfaceModel(compileSurfaceModel(chestRecipe(source,0)),0),open=renderSurfaceModel(compileSurfaceModel(chestRecipe(source,1)),0);
 assert.equal(closed.clipped,false);assert.equal(open.clipped,false);assert.notDeepEqual(open.pixels,closed.pixels);assert.equal(JSON.stringify(source),before);
});
