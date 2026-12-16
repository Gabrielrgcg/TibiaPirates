import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {sceneryLibraryReader,assemblyScenerySource} from '../scripts/scenery-library.mjs';
import {sceneryAtlasHeight,sceneryPlacementSectors} from '../scripts/export-mainland-scenery.mjs';

test('nearest-sampled scenery atlases retain only used rows so sprite overrides have cache headroom',()=>{
 assert.equal(sceneryAtlasHeight(513),513);assert.equal(sceneryAtlasHeight(1023),1023);assert.equal(sceneryAtlasHeight(2),4);
});

test('scenery export reads the saved joined master for every piece and preserves native anchors and internal cuts',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scenery-library-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'joined.json'),config=join(dir,'settings.json'),model={name:'Finished rock',originalSprite:{image:{width:64,height:32},itemIds:[1292,1291]},spriteModel:{anchor:{x:35.5,y:31}},spriteAssembly:{version:1,members:[{id:'world-item-1292',itemId:1292,x:0,y:0,width:32,height:32},{id:'world-item-1291',itemId:1291,x:32,y:0,width:32,height:32}]},scene:{parts:[{kind:'Sphere',sx:49.25}]}};
 await writeFile(file,JSON.stringify(model));await writeFile(config,JSON.stringify({library:[{id:'world-item-1291',collection:'World'},{id:'world-item-1292',collection:'World'},{id:'world-rock-1291',collection:'World',model:file,assemblyMembers:['world-item-1292','world-item-1291']}]}));let fallback=0;const reader=await sceneryLibraryReader({config,reader:{read:async item=>{fallback++;return {model:{name:'old piece'},source:item};},verify:async()=>{}}});
 const items=[1292,1291].map(id=>({id,nativeOrigin:{x:0,y:0},image:{width:32,height:32}})),left=await reader.read(items[0]),right=await reader.read(items[1]);assert.equal(fallback,0);assert.equal(left.model.scene.parts[0].sx,49.25);assert.equal(right.sha256,left.sha256);assert.equal(right.master,'world-rock-1291');assert.deepEqual(left.source.sharedClip,{anchor:{x:35.5,y:31},uMax:32});assert.deepEqual(right.source.sharedClip,{anchor:{x:35.5,y:31},uMin:32});assert.deepEqual(right.source.nativeOrigin,{x:-32,y:0});assert.equal(right.source.nativeOrigin.x+32,left.source.nativeOrigin.x,'Adjacent placements reconstruct one common master origin');assert.deepEqual(model,JSON.parse(await readFile(file)));assert.deepEqual(items[1].nativeOrigin,{x:0,y:0});
 await reader.read({id:2700});assert.equal(fallback,1);await reader.verify();await writeFile(file,JSON.stringify({...model,name:'newer edit'}));await assert.rejects(reader.verify(),/changed during export/i);
});

test('joined export refuses stale registry settings and mismatched assembly member identities',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scenery-library-'));t.after(()=>rm(dir,{recursive:true,force:true}));const config=join(dir,'settings.json');await writeFile(config,JSON.stringify({library:[]}));const reader=await sceneryLibraryReader({config,reader:{read:async()=>null,verify:async()=>{}}});await writeFile(config,JSON.stringify({library:[],changed:true}));await assert.rejects(reader.verify(),/settings changed/i);
 assert.throws(()=>assemblyScenerySource({spriteAssembly:{version:1,members:[]}}, {id:1291}),/incompatible native piece/);
 const model=join(dir,'model.json');await writeFile(model,JSON.stringify({spriteAssembly:{members:[{id:'world-item-99'}]}}));await writeFile(config,JSON.stringify({library:[{id:'world-item-1',collection:'World'},{id:'whole',collection:'World',model,assemblyMembers:['world-item-1','world-item-2']}]}));const invalid=await sceneryLibraryReader({config,reader:{read:async()=>null,verify:async()=>{}}});await assert.rejects(invalid.read({id:1}),/members differ/);
});

test('four-piece cuts partition a whole reference and wide native canvases keep one world origin',()=>{
 const model={originalSprite:{image:{width:64,height:64}},spriteModel:{anchor:{x:32,y:64}},spriteAssembly:{version:1,members:[1,2,3,4].map((id,i)=>({id:'world-item-'+id,itemId:id,x:(i%2)*32,y:Math.floor(i/2)*32,width:32,height:32}))}};
 const sources=[1,2,3,4].map(id=>assemblyScenerySource(model,{id,image:{width:32,height:32},nativeOrigin:{x:0,y:0}}).source);
 assert.deepEqual(sources.map(s=>s.sharedClip),[{anchor:{x:32,y:64},uMax:32,vMax:32},{anchor:{x:32,y:64},uMin:32,vMax:32},{anchor:{x:32,y:64},vMin:32,uMax:32},{anchor:{x:32,y:64},uMin:32,vMin:32}]);
 const well={originalSprite:{image:{width:96,height:64}},spriteModel:{anchor:{x:48,y:64}},spriteAssembly:{version:1,members:[{itemId:1368,x:0,y:0,width:64,height:64},{itemId:1369,x:64,y:0,width:32,height:64}]}};
 const left=assemblyScenerySource(well,{id:1368,image:{width:64,height:64},nativeOrigin:{x:-32,y:-32}}),right=assemblyScenerySource(well,{id:1369,image:{width:32,height:64},nativeOrigin:{x:0,y:-32}});assert.equal(left.source.nativeOrigin.x,right.source.nativeOrigin.x+32);assert.equal(left.source.sharedClip.uMax,right.source.sharedClip.uMin);
});


test('connected structural drafts use their saved path and reject edits during export',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'structural-library-'));t.after(()=>rm(dir,{recursive:true,force:true}));const config=join(dir,'settings.json'),file=join(dir,'mountain.json');await writeFile(file,JSON.stringify({spriteModel:{itemId:918},scene:{parts:[{sz:.598}]}}));await writeFile(config,JSON.stringify({library:[{id:'world-item-918',model:file}]}));const reader=await sceneryLibraryReader({config,reader:{read:async()=>{throw Error('Missing generated library model');},verify:async()=>{}}});const result=await reader.read({id:918});assert.equal(result.model.scene.parts[0].sz,.598);assert.equal(result.master,'world-item-918');await reader.verify();await writeFile(file,'{}');await assert.rejects(reader.verify(),/changed during export/);
});


test('dense multi-floor mountain placements split into bounded sectors without losing instances',()=>{
 const placements=Array.from({length:64*64*6},(_,i)=>({x:i%64,y:Math.floor(i/64)%64,z:Math.floor(i/4096),id:919})),sectors=sceneryPlacementSectors(placements);assert.equal(sectors.length,4);assert.equal(sectors.reduce((n,s)=>n+s.items.length,0),placements.length);for(const s of sectors){assert.equal(s.size,32);assert.ok(s.items.length*8<=65536);assert.ok(s.items.every(p=>p.x>=s.x&&p.x<s.x+s.size&&p.y>=s.y&&p.y<s.y+s.size));}
});


test('structural model placements use native tile origins and floors without duplicates from decorations',async()=>{
 const {structuralPlacements}=await import('../scripts/refresh-models.mjs');const world={origin:{x:448,y:1048},chunks:[{records:[[99,98,6,24,0,918,1.855,0,0,0],[1,2,7,22,0,918,0,0,0,0],[3,4,7,24,0,919,1.855,0,0,0]]}]};assert.deepEqual(structuralPlacements(world,{x:0,y:1112},new Set([918])),[{id:918,x:547,y:162,z:6,elevation:0}]);
});


test('scenery-only publication refuses to discard saved structural models',async t=>{
 const {mkdir}=await import('node:fs/promises'),{buildWorldScenery}=await import('../scripts/build-world-scenery.mjs'),directory=await mkdtemp(join(tmpdir(),'saved-terrain-'));t.after(()=>rm(directory,{recursive:true,force:true}));await mkdir(join(directory,'scenery'));await writeFile(join(directory,'scenery/index.json'),JSON.stringify({models:[{id:918,placementKind:'tile'}]}));await assert.rejects(buildWorldScenery({directory,editorRoot:directory}),/full saved-model refresh/i);const {buildMainlandBundle}=await import('../scripts/build-mainland-bundle.mjs');await assert.rejects(buildMainlandBundle({directory,editorRoot:directory}),/full saved-model refresh/i);
});

test('equivalent native layouts use the same saved master with each tile clipped at its own bounds',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scenery-layout-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'joined.json'),config=join(dir,'settings.json');
 const piece=(id,x,width)=>({id:'world-item-'+id,itemId:id,x,y:0,width,height:32});
 const spriteAssembly={version:1,members:[piece(10,0,64)],equivalentLayouts:[[piece(11,0,32),piece(12,32,32)]]};
 await writeFile(file,JSON.stringify({originalSprite:{image:{width:64,height:32}},spriteModel:{anchor:{x:32,y:32}},spriteAssembly}));
 const entries=[10,11,12].map(id=>({id:'world-item-'+id,collection:'World'}));
 await writeFile(config,JSON.stringify({library:[...entries,{id:'rubble',collection:'World',assemblyMembers:entries.map(e=>e.id),model:file}]}));
 const reader=await sceneryLibraryReader({config,reader:{verify:async()=>{}}});
 const tile=await reader.read({id:12,image:{width:32,height:32}});
 assert.equal(tile.master,'rubble');assert.equal(tile.source.sharedClip.uMin,32);assert.equal(tile.source.nativeOrigin.x,-32);
 assert.equal((await reader.read({id:10,image:{width:64,height:32}})).sha256,tile.sha256);
});

test('map footprints choose shared masters and repeated table clips only for complete same-floor layouts',async()=>{
 const {matchAssemblyPlacements}=await import('../scripts/scenery-library.mjs');
 const member=(itemId,x)=>({itemId,x,y:0,width:32,height:32});
 const table=[member(10,0),member(11,32),member(11,64),member(12,96)];
 const short=[member(10,0),member(12,32)];
 const masters=[{id:'long',layouts:[table]},{id:'short',layouts:[short]}];
 const items=[10,11,12].map(id=>({id,nativeOrigin:{x:0,y:0}}));
 const placements=[10,11,11,12,10,12,10,12].map((id,x)=>({id,x,y:1,z:x===7?6:7,elevation:0}));
 const selected=matchAssemblyPlacements(masters,items,placements);
 assert.deepEqual(placements.map(p=>selected.get(p)?.key),['long:0:0','long:32:0','long:64:0','long:96:0','short:0:0','short:32:0',undefined,undefined]);
 assert.throws(()=>matchAssemblyPlacements([...masters,{id:'conflict',layouts:[table]}],items,placements),/overlap/i);
});

test('scenery atlas packs new tiles alongside a tall texture and preserves its border',async()=>{
 const {placeSceneryTile}=await import('../scripts/export-mainland-scenery.mjs');
 const skyline=new Uint16Array(16);
 assert.deepEqual(placeSceneryTile(skyline,6,12),{x:1,y:1});
 assert.deepEqual(placeSceneryTile(skyline,6,4),{x:9,y:1});
 assert.deepEqual(placeSceneryTile(skyline,6,6),{x:9,y:7});
 assert.equal(placeSceneryTile(skyline,7,1),null);
});
