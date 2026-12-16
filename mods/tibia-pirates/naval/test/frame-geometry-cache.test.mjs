import test from 'node:test';
import assert from 'node:assert/strict';
import {DeckGeometry,deckFaces} from '../src/deck-geometry.mjs';
import {OceanGeometry} from '../src/ocean-surface.mjs';
import {OceanMesh} from '../src/ocean-mesh.mjs';
import {OCEAN_EFFECTS,SEA_STATES,warpOceanPoint} from '../src/ocean-effects.mjs';
import {createCaravelBlueprint} from '../src/simulation.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('turning retains deck vertex and projection buffers across exact headings',()=>{
 const parts=createCaravelBlueprint(),part=parts.find(p=>p.kind==='deck'),cache=new DeckGeometry(parts);
 const a=cache.get(part,.1),top=a.faces.find(f=>f.face.kind==='top'),vertices=top.vertices,point=vertices[0],screen=top.screen,plank=a.planks[0];
 const b=cache.get(part,.100001),next=b.faces.find(f=>f.face.kind==='top');
 assert.equal(next.vertices,vertices);assert.equal(next.vertices[0],point);assert.equal(next.screen,screen);assert.equal(b.planks[0],plank);
 assert.deepEqual(b.faces.map(f=>f.face),deckFaces(part,parts,.100001));
});

test('deck geometry retains every face, riser and plank while caching exact headings',()=>{
 const parts=createCaravelBlueprint(),cache=new DeckGeometry(parts),decks=parts.filter(p=>p.kind==='deck');
 for(const heading of [0,.42,1.2,Math.PI/2,2.3,3.1,4.5,5.6])for(const part of decks){
  const entry=cache.get(part,heading);
  assert.deepEqual(entry.faces.map(f=>f.face),deckFaces(part,parts,heading));
  assert.equal(entry.planks.length,2);
  assert.equal(cache.get(part,heading),entry);
  for(const shape of [...entry.faces,...entry.planks])for(let i=0;i<shape.local.length;i++){
   const p=shape.local[i],q=shape.vertices[i],c=Math.cos(heading),s=Math.sin(heading);
   assert.deepEqual(q,{xc:p.x*c,ys:p.y*s,xs:p.x*s,yc:p.y*c,z:p.z});
  }
 }
 const first=cache.get(decks[0],.42);assert.notEqual(cache.get(decks[0],.420001),first,'headings never snap');
 const resized=cache.get(decks[0],.420001,.7);assert.notEqual(resized,cache.get(decks[0],.420001,1),'visual scale invalidates rotated vertices');
 const hole=decks.find(p=>p.z<1),opened=parts.filter(p=>p!==hole),changed=new DeckGeometry(opened);
 assert.equal(changed.get(hole,0),undefined);
 for(const part of opened.filter(p=>p.kind==='deck'))assert.deepEqual(changed.get(part,0).faces.map(f=>f.face),deckFaces(part,opened,0));
});

function originalMesh(view,age,accelerated){
 const columns=Math.min(accelerated?64:20,Math.max(2,Math.ceil(view.width/(accelerated?20:72))));
 const rows=Math.min(accelerated?48:14,Math.max(2,Math.ceil(view.height/(accelerated?20:72))));
 const u=view.unit*view.camera.zoom,points=[];
 for(let row=0;row<=rows;row++)for(let column=0;column<=columns;column++){
  const x=column*view.width/columns,y=row*view.height/rows;
  const world={x:view.camera.x+(x-view.width/2)/u,y:view.camera.y-(y-view.height*.53-view.camera.offsetY)/u};
  const source=warpOceanPoint(world,view.time,view.oceanEffects,age);
  points.push({x,y,sx:view.width/2+(source.x-view.camera.x)*u,sy:view.height*.53+view.camera.offsetY-(source.y-view.camera.y)*u});
 }
 return {columns,rows,points};
}

test('retained ocean grids match both original flow phases through resize, weather, pan and replay',()=>{
 const cache=new OceanGeometry(),frames=[{age:7.9,opacity:1},{age:3.9,opacity:.975}];
 const view={width:390,height:844,unit:26,camera:{x:510,y:330,zoom:.25,offsetY:-18},time:7.9};
 for(const accelerated of [false,true])for(const width of [390,1280,1920])for(const waves of [[],SEA_STATES.storm.waves]){
  const v={...view,width,oceanEffects:{waves,vortex:OCEAN_EFFECTS.vortex}};
  const meshes=cache.update(v,frames,accelerated),points=meshes[0].points,point=points[0];
  for(let i=0;i<frames.length;i++)assert.deepEqual(meshes[i],originalMesh(v,frames[i].age,accelerated));
  const repeated=cache.update(v,frames,accelerated);assert.equal(repeated[0].points,points);assert.equal(repeated[0].points[0],point);
  const moved={...v,time:-.1,camera:{...v.camera,x:500,y:300,zoom:.73,offsetY:4}};
  const next=cache.update(moved,frames,accelerated);
  for(let i=0;i<frames.length;i++)assert.deepEqual(next[i],originalMesh(moved,frames[i].age,accelerated));
  assert.equal(next[0].points,points,'camera movement does not allocate another grid');
  const invisiblePhase=[frames[0],{age:4,opacity:0}];
  const zero=cache.update(moved,invisiblePhase,accelerated);
  assert.deepEqual(zero[1],originalMesh(moved,4,accelerated),'zero-opacity phase still preserves Canvas source bounds');
  const calm={...moved,oceanEffects:{waves:[],vortex:null}},single=cache.update(calm,frames.slice(0,1),accelerated);
  assert.equal(single.length,1);assert.equal(single[0].columns,1);assert.equal(single[0].rows,1);assert.equal(single[0].points.length,4);
  const [a,b,c,d]=single[0].points;
  // The flat representation must reproduce every original source-grid sample.
  for(const p of originalMesh(calm,frames[0].age,accelerated).points){
   const x=p.x/calm.width,y=p.y/calm.height;
   for(const axis of ['sx','sy']){
    const sample=a[axis]*(1-x)*(1-y)+b[axis]*x*(1-y)+c[axis]*(1-x)*y+d[axis]*x*y;
    assert.ok(Math.abs(sample-p[axis])<1e-9,`${axis}: ${sample} != ${p[axis]}`);
   }
  }
 }
 cache.dispose();assert.equal(cache.meshes.length,0);
});

test('ocean index uploads retain the original triangle order with one packed copy per grid vertex',t=>{
 const browser=installCanvas(t),uploads=[],indices=[],draws=[],deleted=[];
 const gl=new Proxy({VERSION:1,ARRAY_BUFFER:2,ELEMENT_ARRAY_BUFFER:3,getParameter:()=>true,isContextLost:()=>false,
  getShaderParameter:()=>true,getProgramParameter:()=>true,createShader:()=>({}),createProgram:()=>({}),createBuffer:()=>({}),createTexture:()=>({}),
  bufferData:(target,data)=>{if(target===3)indices.push([...data]);},bufferSubData:(_target,_offset,data)=>uploads.push([...data]),
  drawElements:(_kind,count)=>draws.push(count),deleteBuffer:buffer=>deleted.push(buffer),
 },{get:(target,key)=>target[key]??(()=>{})});
 document.createElement=()=>({width:0,height:0,getContext:()=>gl,addEventListener(){}});
 const gpu=new OceanMesh();
 const mesh={columns:1,rows:1,points:[{x:0,y:0,sx:2,sy:4},{x:8,y:0,sx:10,sy:4},{x:0,y:8,sx:2,sy:12},{x:8,y:8,sx:10,sy:12}]};
 const paint=()=>gpu.paint(browser.context,{width:16,height:16},[mesh],[{opacity:1}],{x:0,y:0},1,{width:8,height:8});
 paint();paint();assert.deepEqual(indices,[[0,1,3,0,3,2]]);assert.deepEqual(draws,[6,6]);
 assert.equal(uploads[0].length,16);assert.deepEqual(uploads[0],[-1,1,.125,.25,1,1,.625,.25,-1,-1,.125,.75,1,-1,.625,.75]);
 gpu.dispose();assert.equal(deleted.length,2,'both index and vertex buffers are released');
});
