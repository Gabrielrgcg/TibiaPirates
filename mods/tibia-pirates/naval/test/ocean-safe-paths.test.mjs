import test from 'node:test';
import assert from 'node:assert/strict';
import {OceanGeometry} from '../src/ocean-surface.mjs';
import {OceanMesh} from '../src/ocean-mesh.mjs';
import {WaterSurface,WATER_LAYERS} from '../src/water-surface.mjs';
import {SEA_STATES} from '../src/ocean-effects.mjs';
import {installCanvas} from './helpers/canvas.mjs';

const view={width:1440,height:1000,unit:26,time:30,camera:{x:500,y:-300,zoom:.8,offsetY:17},current:{x:.2,y:-.1},oceanEffects:{waves:[],vortex:null}};
const frames=[{age:0,opacity:1}];
function fixture(t){
 const browser=installCanvas(t),calls={programs:0,deleted:0,vertices:0},gl=new Proxy({VERSION:1,BLEND:2,getParameter:()=> 'WebGL1',isContextLost:()=>false,getExtension:()=>null,
  getShaderParameter:()=>true,getProgramParameter:()=>true,createShader:()=>({}),createProgram:()=>{calls.programs++;return {};},createBuffer:()=>({}),createTexture:()=>({}),deleteProgram:()=>calls.deleted++,bufferSubData:()=>calls.vertices++,
 },{get:(o,k)=>o[k]??(()=>{})});
 document.createElement=()=>({width:0,height:0,getContext:kind=>kind==='webgl'?gl:browser.context,addEventListener(){}});
 const mesh=new OceanMesh();t.after(()=>mesh.dispose());
 const water={layers:WATER_LAYERS.map(l=>({...l,tile:{width:256,height:256}})),reflections:{enabled:true,opacity:.5},motion:{advance(){},displacement:()=>({x:0,y:0})},noise:null};
 return {mesh,water,calls,ctx:browser.context};
}
test('calm geometry uses four retained identity corners and deformed seas retain their grid',()=>{
 const geometry=new OceanGeometry(),flat=geometry.update(view,frames,true)[0];assert.equal(flat.points.length,4);assert.equal(flat.static,true);
 assert.deepEqual(flat.points.map(p=>[p.x,p.y,p.sx,p.sy]),[[0,0,0,0],[1440,0,1440,0],[0,1000,0,1000],[1440,1000,1440,1000]]);
 assert.equal(geometry.update({...view,time:31,camera:{...view.camera,x:800,zoom:2}},frames,true)[0],flat);
 const wavy=geometry.update({...view,oceanEffects:{waves:SEA_STATES.storm.waves,vortex:null}},frames,true)[0];assert.ok(wavy.points.length>100);assert.ok(wavy.points.some(p=>p.sx!==p.x));
 const vortex=geometry.update({...view,oceanEffects:{waves:[],vortex:{x:500,y:-300,radius:100,core:9,pull:4,swirl:6,depth:4}}},[{age:3,opacity:1}],true)[0];assert.ok(vortex.points.length>100);assert.ok(vortex.points.some(p=>p.sx!==p.x));
 assert.equal(geometry.update(view,frames,true)[0],flat);
});
test('calm ocean draws do not stream vertex data each frame',t=>{
 const {mesh,water,calls,ctx}=fixture(t),geometry=new OceanGeometry(),flat=geometry.update(view,frames,true);
 mesh.paintMaterial(ctx,water,flat,frames,view,null);const count=calls.vertices;
 mesh.paintMaterial(ctx,water,flat,frames,{...view,time:31,camera:{...view.camera,x:600}},null);
 assert.equal(calls.vertices,count);assert.equal(mesh.vertexUploadBytes,0);
});
test('loading prewarms needed material programs once, without advancing water motion',t=>{
 const {mesh,water,calls}=fixture(t);let advances=0;water.motion.advance=()=>advances++;
 mesh.prewarm(water,view);const programs=calls.programs;assert.equal(programs,3);assert.equal(advances,0);
 mesh.prewarm(water,view);assert.equal(calls.programs,programs);
 mesh.dispose();assert.equal(calls.deleted,programs);
});
test('shader variants are bounded and reusing an effect combination never recompiles',t=>{
 const {mesh,water,calls,ctx}=fixture(t),geometry=new OceanGeometry();
 for(let repeat=0;repeat<3;repeat++)for(const waves of [[],SEA_STATES.storm.waves])for(const enabled of [false,true]){
  const scene={...view,oceanEffects:{waves,vortex:null}};water.reflections.enabled=enabled;mesh.paintMaterial(ctx,water,geometry.update(scene,frames,true),frames,scene,null);
 }
 assert.equal(calls.programs,5);assert.equal(mesh.materialPrograms.size,4);mesh.dispose();assert.equal(calls.deleted,5);
});
test('disposing water during image loading prevents late shader prewarming',async t=>{
 installCanvas(t);const water=new WaterSurface({useWorker:false});water.dispose();assert.equal(await water.prewarm(view),false);assert.equal(water.ocean,undefined);
});
test('missing water images skip optional shader prewarming',async t=>{
 installCanvas(t);const water=new WaterSurface({useWorker:false});t.after(()=>water.dispose());assert.equal(await water.prewarm(view),false);assert.equal(water.ocean,undefined);
});
test('calm intervals retain the deformable grid for returning waves',()=>{
 const geometry=new OceanGeometry(),storm={...view,oceanEffects:{waves:SEA_STATES.storm.waves,vortex:null}},points=geometry.update(storm,frames,true)[0].points;
 geometry.update(view,frames,true);assert.ok(geometry.update({...storm,time:31},frames,true)[0].points===points,'returning waves reuse their grid');
 geometry.dispose();assert.equal(geometry.meshes.length,0);
});
