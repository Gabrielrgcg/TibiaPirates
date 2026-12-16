import test from 'node:test';import assert from 'node:assert/strict';
import {tagAuthoredTerrain} from '../scripts/build-mainland-world.mjs';
import {coastWorldGeometry,coastChunkBytes} from '../src/coast-world-view.mjs';
import {STOREY_HEIGHT,GROUND_HEIGHT,validateCoastWorld} from '../src/coast-world.mjs';
test('shoreline structural rebuild keeps installed authored mountains instead of rendering generated replacements',()=>{
 const records=[[0,0,7,24,0,919,1.855,0,0,0]],world={version:1,storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,origin:{x:0,y:0},revision:'a'.repeat(64),atlas:{filename:'world-atlas.png',width:1020,height:34},materials:[[0,0,0]],chunks:[{x:0,y:0,records}]},ids=new Set([919,918]),atlas=Buffer.from('fixture atlas');
 tagAuthoredTerrain(world,ids,atlas);validateCoastWorld(world);assert.deepEqual(world.authoredModels,[918,919]);assert.equal(world.chunks[0].records,records);assert.equal(coastChunkBytes(world.chunks[0]),0);const mesh=coastWorldGeometry(world.chunks[0],world);assert.equal(mesh.attributes.position.count,0);mesh.dispose();
 const revision=world.revision;tagAuthoredTerrain(world,new Set([918,919]),atlas);assert.equal(world.revision,revision);tagAuthoredTerrain(world,new Set([918]),atlas);assert.notEqual(world.revision,revision);assert.deepEqual([...ids],[919,918]);
});
