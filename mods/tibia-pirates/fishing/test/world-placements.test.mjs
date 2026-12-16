import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePlacements,placementOffset,shiftSolid,shiftDoor,EMPTY_PLACEMENTS} from '../src/world-placements.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {coastWorldGeometry,coastChunkBytes} from '../src/coast-world-view.mjs';
import {LandClient} from '../../naval/src/land-client.mjs';

test('project placements accept bounded static model offsets and reject hostile or unbounded edits',()=>{
 const p=validatePlacements({version:1,entries:{'wall:1026':[.25,-.5,.1],'scenery:1526':[0,0,-.2]}});
 assert.deepEqual(placementOffset(p,'wall',1026),[.25,-.5,.1]);assert.deepEqual(placementOffset(p,'scenery',1026),[0,0,0]);
 for(const entries of [{'../wall':[0,0,0]},{'wall:1':[NaN,0,0]},{'wall:1':[5,0,0]},{'wall:1':[0,0,3]},{'player:1':[0,0,0]}])assert.throws(()=>validatePlacements({version:1,entries}));
 assert.throws(()=>validatePlacements({version:1,entries:{},path:'elsewhere'}));assert(Object.isFrozen(p.entries));
});
test('only matching static solids move, including complete door geometry without changing identity',()=>{
 const p=validatePlacements({version:1,entries:{'wall:1026':[1,.5,.2],'scenery:1526':[-.5,0,-.1]}}),door=['door:31:5:7',31.5,5.5,1.2,1,0,0,1026];
 assert.deepEqual(shiftDoor(door,p),[door[0],32.5,6,1.4,1,0,0,1026]);
 const a=[31.75,5,.25,1,1.2,3,0,'31:5:7:1026'];assert.deepEqual(shiftSolid(a,p,new Map()),[32.75,5.5,.25,1,1.4,3.2,0,a[7]]);assert.equal(a[0],31.75);
 assert.equal(shiftSolid([0,0,1,1,1,2,0,'terrain:7:1026'],p,new Map())[0],0);
 assert.equal(shiftSolid([31,5,.1,.5,1.2,2,1,door[0]],p,new Map([[door[0],1026]]))[0],32);
});
function geometry(){const index={version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[[0,0,0,1],[1,0,1,1]]},data={surfaces:[[0,0,32,32,0,0,0,0,0,7]],solids:[[31.75,5,.25,1,0,2,0,'31:5:7:1026']],doors:[]};return new LandGeometry(index,{readChunk:([x])=>x===0?data:{surfaces:[[32,0,32,32,0,0,0,0,0,7]],solids:[],doors:[]}});}
test('translated collision is found across source chunk boundaries and resets exactly',()=>{
 const g=geometry(),w=new LandWorld(g);assert.equal(g.query(32.7,5.1,33.1,5.9).solids.length,0);
 g.setPlacements(validatePlacements({version:1,entries:{'wall:1026':[1,0,0]}}));
 assert.equal(g.query(32.7,5.1,33.1,5.9).solids.length,1);assert.equal(g.query(31.7,5.1,32.1,5.9).solids.length,0);assert.equal(w.clearance({x:32.9,y:5.5,z:0}),false);
 const query=g.query(32.7,5.1,33.1,5.9);query.solids[0][0]=900;assert.equal(g.query(32.7,5.1,33.1,5.9).solids[0][0],32.75);
 g.setPlacements(EMPTY_PLACEMENTS);assert.equal(g.query(32.7,5.1,33.1,5.9).solids.length,0);assert.equal(g.query(31.7,5.1,32.1,5.9).solids.length,1);
});
test('live structural offsets move every matching mesh, retain other walls and expose source face identities',()=>{
 const chunk={records:[[0,0,7,5,0,1026,1.75,3,0,2],[4,0,6,5,0,1026,1.75,3,0,2],[6,0,7,5,0,1027,1.75,3,0,2]]},world={origin:{x:100,y:200},atlas:{width:1020,height:34},materials:[[0,0,0]],selectable:true},before=coastWorldGeometry(chunk,world),document=validatePlacements({version:1,entries:{'wall:1026':[.25,.5,.1]}}),after=coastWorldGeometry(chunk,{...world,placements:document});
 try{assert.deepEqual(after.attributes.normal.array,before.attributes.normal.array);assert.deepEqual(after.attributes.uv.array,before.attributes.uv.array);assert.equal(after.attributes.position.array.byteLength+after.attributes.normal.array.byteLength+after.attributes.uv.array.byteLength,coastChunkBytes(chunk,[0,15],document));for(const [i,[face,record]]of after.userData.records.entries()){const end=after.userData.records[i+1]?.[0]??after.attributes.position.count/3;for(let v=face*3;v<end*3;v++){const delta=record<2?[.25,.1,-.5]:[0,0,0];for(let axis=0;axis<3;axis++)assert(Math.abs(after.attributes.position.array[v*3+axis]-before.attributes.position.array[v*3+axis]-delta[axis])<1e-5);}}}finally{before.dispose();after.dispose();}
});
test('equivalent snapshot documents retain collision/cache identity, while a real edit invalidates routing',()=>{
 const client=new LandClient(),doc={version:1,entries:{'wall:1026':[.25,0,0]}};client.setPlacements(doc);const first=client.placements;client.setPlacements(structuredClone(doc));assert.equal(client.placements,first);
 const g=geometry(),w=new LandWorld(g),before=w.navigationRevision;g.setPlacements(validatePlacements(doc));assert.notEqual(w.navigationRevision,before);const edited=w.navigationRevision;g.setPlacements(validatePlacements(structuredClone(doc)));assert.equal(w.navigationRevision,edited);
});
test('editor single-floor inspection retains selectable surface walls while ordinary cave clipping stays unchanged',()=>{
 const chunk={records:[[0,0,7,5,0,1026,1.75,3,0,2]]},world={origin:{x:100,y:200},atlas:{width:1020,height:34},materials:[[0,0,0]],selectable:true,onlyFloor:true},edited=coastWorldGeometry(chunk,world,[7,7]),ordinary=coastWorldGeometry(chunk,{...world,onlyFloor:false},[7,7]);try{assert(edited.attributes.position.count>0);assert.equal(ordinary.attributes.position.count,0);assert.equal(edited.attributes.position.count*32,coastChunkBytes(chunk,[7,7],EMPTY_PLACEMENTS,true));}finally{edited.dispose();ordinary.dispose();}
});
test('revisioned placement loads block prediction and reject late responses or mismatched revisions',async()=>{
 const jobs=[],client=new LandClient({fetchImpl:(url,options)=>new Promise(ok=>jobs.push({url,options,ok}))});client.descriptor={url:'/map/land-index.json'};client.geometry=geometry();client.world=new LandWorld(client.geometry);
 const actor={terrainSupport:'land',worldPosition:{x:10,y:10,z:0}},input={moveX:1,moveY:0},a='a'.repeat(64),b='b'.repeat(64);client.setPlacements({version:1,revision:a});assert.equal(client.movement(actor,input).moveX,0);client.setPlacements({version:1,revision:b});assert(jobs[0].options.signal.aborted);
 jobs[1].ok(new Response(JSON.stringify({revision:b,document:{version:1,entries:{'wall:1026':[.5,0,0]}}})));await new Promise(ok=>setImmediate(ok));assert.equal(client.placements.entries['wall:1026'][0],.5);assert.equal(client.movement(actor,input).moveX,1);
 jobs[0].ok(new Response(JSON.stringify({revision:a,document:{version:1,entries:{'wall:1026':[1,0,0]}}})));await new Promise(ok=>setImmediate(ok));assert.equal(client.placements.entries['wall:1026'][0],.5);
 client.setPlacements({version:1,revision:'c'.repeat(64)});jobs[2].ok(new Response(JSON.stringify({revision:b,document:{version:1,entries:{}}})));await new Promise(ok=>setImmediate(ok));assert(client.placementFailed);assert.equal(client.movement(actor,input).moveX,0);client.setPlacements({version:1,revision:'d'.repeat(64)});jobs[3].ok(new Response(JSON.stringify({revision:'d'.repeat(64),document:{version:1,entries:{}}})));await new Promise(ok=>setImmediate(ok));assert.equal(client.error,null);assert.equal(client.movement(actor,input).moveX,1);client.dispose();
});


test('tile models translate floor and pitched roof support across chunks and restore their original positions',()=>{
 const index={version:1,revision:'a'.repeat(64),width:64,height:64,size:32,chunks:[[0,0,0,1],[1,0,1,1]]},g=new LandGeometry(index,{readChunk:([x])=>x?{surfaces:[],solids:[],doors:[],surfaceItems:[]}:{surfaces:[[31,5,1,1,0,0,0,0,0,7],[30,5,1,1,4,0,.5,.5,0,5]],surfaceItems:[100,101],solids:[[31,7,1,1,0,1,0,'terrain:7:102']],doors:[]}});
 const doc=validatePlacements({version:1,entries:{'tile:100':[1,0,.2],'tile:101':[0,1,.1],'tile:102':[1,0,.3]}});g.setPlacements(doc);const w=new LandWorld(g);assert.equal(w.support({x:32.5,y:5.5,z:.2})?.z,.2);assert.equal(w.support({x:31.5,y:5.5,z:0}),null);assert(Math.abs(w.support({x:30.5,y:6.5,z:4.35})?.z-4.35)<1e-8);assert.equal(g.query(32,7,33,8).solids[0][4],.3);
 const row=g.query(32,5,33,6).surfaces[0];row.r[0]=999;assert.equal(g.query(32,5,33,6).surfaces[0].r[0],32);g.setPlacements(EMPTY_PLACEMENTS);assert.equal(w.support({x:31.5,y:5.5,z:0})?.z,0);
});
test('floor, roof and mountain geometry shares tile offsets and preserves source selection, UVs and normals',()=>{
 const chunk={records:[[0,0,7,22,0,100,0,0,0,0],[2,0,6,23,0,101,0,.4,.4,0],[4,0,7,24,0,102,1,3,0,2]]},world={origin:{x:100,y:200},atlas:{width:1020,height:34},materials:[[0,0,0]],selectable:true},before=coastWorldGeometry(chunk,world),doc=validatePlacements({version:1,entries:{'tile:100':[.25,0,.1],'tile:101':[.25,0,.1],'tile:102':[.25,0,.1]}}),after=coastWorldGeometry(chunk,{...world,placements:doc});try{assert.deepEqual(after.attributes.uv.array,before.attributes.uv.array);assert.deepEqual(after.attributes.normal.array,before.attributes.normal.array);for(let i=0;i<after.attributes.position.count;i++){assert(Math.abs(after.attributes.position.getX(i)-before.attributes.position.getX(i)-.25)<1e-5);assert(Math.abs(after.attributes.position.getY(i)-before.attributes.position.getY(i)-.1)<1e-5);}assert.equal(coastChunkBytes(chunk,[0,15],doc),after.attributes.position.count*32);}finally{before.dispose();after.dispose();}
});


test('surface-aware collision streaming validates revision, identity and sector size before installation',async()=>{
 for(const stale of [false,'collision','items']){const g=geometry(),revision=g.index.revision,requests=[],client=new LandClient({fetchImpl:async url=>{requests.push(url);return new Response(JSON.stringify({key:'0:0',surfaceRevision:(stale==='items'?'d':'c').repeat(64),revision:stale==='collision'?'b'.repeat(64):revision,data:{surfaces:[[1,1,1,1,0,0,0,0,0,7]],surfaceItems:[100],surfaceTiles:[],solids:[],doors:[]}}));}});client.geometry=g;client.descriptor={url:'/map/land-index.json',revision,surfaceModels:1,surfaceRevision:'c'.repeat(64)};client.load('0:0');await new Promise(ok=>setImmediate(ok));assert(requests[0].includes('land-sector.json?key=0%3A0'));if(stale){assert(client.error);assert.equal(g.cache.size,0);}else{assert.equal(client.error,undefined);assert.equal(g.cache.get('0:0').surfaceItems[0],100);}client.dispose();}
});
test('only an edited tile partitions merged terrain; unchanged neighbours retain support and reset coalesces again',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:64,height:64,size:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[[10,5,2,1,1.205,0,0,0,0,7]],surfaceItems:[0],surfaceTiles:[10,5,7,100,0,11,5,7,101,0],solids:[],doors:[]});assert.equal(g.query(10,5,12,6).surfaces.length,1);g.setPlacements({version:1,entries:{'tile:100':[0,0,.2]}});const w=new LandWorld(g);assert.equal(w.support({x:10.5,y:5.5,z:1.405}).z,1.405);assert.equal(w.support({x:11.5,y:5.5,z:1.205}).z,1.205);assert.equal(g.query(10,5,12,6).surfaces.length,2);g.setPlacements(EMPTY_PLACEMENTS);assert.equal(g.query(10,5,12,6).surfaces.length,1);
});

test('looking down from the surface budgets and builds only the cave floor from structural records',()=>{
 const floor=[0,0,8,22,0,100,0,0,0,0],roof=[1,0,8,23,0,101,0,.4,.4,0];
 const records=[floor,roof,[2,0,8,24,0,102,2,3,0,0],[3,0,8,5,0,103,1.75,3,0,0]];
 const world={origin:{x:0,y:0},atlas:{width:1020,height:34},materials:[[0,0,0]],onlyFloor:true};
 for(const viewFloor of [6,7,8]){
  const chunk={records},visible={records:viewFloor>7?records:[floor]};
  const geometry=coastWorldGeometry(chunk,{...world,viewFloor},[6,9]),expected=coastWorldGeometry(visible,{...world,viewFloor},[6,9]);
  try{assert.deepEqual(geometry.attributes.position.count,expected.attributes.position.count);
   assert.equal(coastChunkBytes(chunk,[6,9],undefined,true,false,viewFloor),expected.attributes.position.count*32);
  }finally{geometry.dispose();expected.dispose();}
 }
});
