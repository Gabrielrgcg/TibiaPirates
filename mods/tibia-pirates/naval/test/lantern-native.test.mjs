import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createLanternMap,loadLanternMainland,sourceToWorld,LANTERN_DIRECTORY} from '../src/lantern/map.mjs';
import {ROOK_SPAWN,simpleBoat} from '../src/lantern/catalog.mjs';
import {starterBoat,checkBoat} from '../src/campaign-shipyard.mjs';
test('the playable world refuses invented terrain or an export without original Rookgaard',()=>{
 assert.throws(()=>createLanternMap(),/native Rookgaard/);
 const p=sourceToWorld({x:32097,y:32219,z:7},{origin:{x:64,y:926},sourceBounds:{x1:31956,y1:31571}});assert.deepEqual(p,{x:205.5,y:277.5,z:1.205});
});
test('unarmed exploration boats are valid only when explicitly requested by their own mode',()=>{
 const boat=simpleBoat(starterBoat(3));assert.equal(checkBoat(boat).ready,false);assert.equal(checkBoat(boat,{unarmed:true}).ready,true);
});
test('installed original Rookgaard retains the native coastline, collision revision and source placement',{skip:!existsSync(resolve(LANTERN_DIRECTORY,'lantern-layout.json'))},()=>{
 const native=loadLanternMainland(),atlas=createLanternMap({mainland:native}),inventory=JSON.parse(readFileSync(resolve(LANTERN_DIRECTORY,'inventory.json'))),profile=JSON.parse(readFileSync(resolve(LANTERN_DIRECTORY,'profile.json')));
 assert.ok(inventory.townSeeds.includes('Rookgaard'));assert.deepEqual(atlas.profile.rects,profile.rects);assert.equal(atlas.index.revision,profile.land.revision);assert.equal(atlas.profile.raster.url,'/lantern/coastal-native/mainland/manifest.json');
 const spawn=sourceToWorld(ROOK_SPAWN,native.lanternLayout);assert.ok(Math.hypot(spawn.x-atlas.cities[0].spawn.x,spawn.y-atlas.cities[0].spawn.y)<2);
 for(const site of atlas.sites.filter(s=>!s.sea&&!s.ship))assert.ok(atlas.geometry.query(site.x,site.y,site.x,site.y).surfaces.length,site.id+' uses native ground');
});
