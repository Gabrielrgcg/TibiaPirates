import test from 'node:test';
import assert from 'node:assert/strict';
import {lanternBundleFiles} from '../scripts/build-lantern-map.mjs';

test('Lantern reuses native, structural and edited scenery assets from one revision',()=>{
 const manifest={worldRegions:[{filename:'world/r.bin',atlas:'world/r.png'}],scenery:{files:[{filename:'scenery/index.json'},{filename:'scenery/placements.bin'}]},floorCommands:[1],doorSectors:[1],land:{}};
 const files=lanternBundleFiles(manifest);for(const name of ['inventory.json','floor-mask.bin','floors.bin','land-sectors.bin','door-sectors.bin','world/r.bin','world/r.png','scenery/placements.bin'])assert.ok(files.includes(name),name);
 assert.equal(new Set(files).size,files.length);assert.throws(()=>lanternBundleFiles({...manifest,worldRegions:[{filename:'../master.otbm',atlas:'atlas.png'}]}),/asset path/);
 assert.throws(()=>lanternBundleFiles({...manifest,land:null}),/collision/);
});
