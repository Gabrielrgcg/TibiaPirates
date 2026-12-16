import test from 'node:test';
import assert from 'node:assert/strict';
import {generateBountyMap,terrainBody} from '../src/bounty-map.mjs';
import {seabedLevel} from '../src/ship-hardware.mjs';
import {TerrainFoundations,foundationGeometry} from '../src/terrain-foundations.mjs';
import {foundationRaster,foundationProjection,foundationWaterBody} from '../src/terrain-foundation-raster.mjs';
import {decodeHeight,seabedFade} from '../src/water-material.mjs';
import {WaterBodyRenderer} from '../src/water-body-renderer.mjs';
import {PerspectiveFoundations} from '../../fishing/src/perspective-foundations.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import {installCanvas} from './helpers/canvas.mjs';
import {shoalModels} from '../src/shoal-models.mjs';

const island={id:'reef-a',kind:'rock',model:'rock-1',x:120,y:96,z:0,heading:.73,scale:3};

test('seabed opacity grows smoothly with relative depth and fully hides rock at the bottom',()=>{
  for(const depth of [5,8,11]){
    assert.equal(seabedFade(1,depth),1);assert.equal(seabedFade(0,depth),1);
    assert.equal(seabedFade(-depth,depth),0);assert.equal(seabedFade(-depth-1,depth),0);
    const values=[0,.2,.4,.6,.8,1].map(f=>seabedFade(-depth*f,depth));
    assert.ok(values.every((v,i)=>!i||v<=values[i-1]));assert.ok(values[4]<.2);assert.ok(values[2]>.8);
  }
  assert.equal(seabedFade(-8),1,'ordinary water bodies retain existing opacity');
});

test('rock and coral foundations overlap the shelf and widen down to the actual seabed',()=>{
  for(const model of Object.keys(shoalModels))for(const scale of [2,3,4.2])for(const z of [-2,0,1]){
    const o={...island,kind:model.split('-')[0],model,scale,z},g=foundationGeometry(o,860),shelf=shoalModels[model].scene.parts[0];
    assert.equal(g.positions.length,24*9);assert.equal(g.colors.length,g.positions.length);
    assert.equal(g.rings.length,3);assert.ok(g.rings.every(r=>r.length===6));
    for(const p of g.rings[0]){
      const x=p.x*Math.cos(o.heading)+p.y*Math.sin(o.heading),y=-p.x*Math.sin(o.heading)+p.y*Math.cos(o.heading);
      assert.ok(((x/(shelf.sx/64*scale))**2+(y/(shelf.sy/64*scale))**2+((p.z-z-shelf.z/32*scale)/(shelf.sz/64*scale))**2)<1,'attachment is inside existing shelf');
    }
    for(let i=0;i<6;i++){
      assert.ok(Math.hypot(g.rings[2][i].x,g.rings[2][i].y)>Math.hypot(g.rings[1][i].x,g.rings[1][i].y));
      const p=g.rings[2][i];assert.ok(p.z<seabedLevel({x:o.x+p.x,y:o.y+p.y},860));
    }
    for(let i=0;i<g.positions.length;i+=9){
      const p=g.positions,a=[p[i+3]-p[i],p[i+4]-p[i+1],p[i+5]-p[i+2]],b=[p[i+6]-p[i],p[i+7]-p[i+1],p[i+8]-p[i+2]];
      const normal=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2]];
      assert.ok(normal[0]*(p[i]+p[i+3]+p[i+6])+normal[1]*(p[i+1]+p[i+4]+p[i+7])>0,'outward triangle winding');
    }
  }
});

test('stable seeds produce irregular faces without affecting ice or source collision geometry',()=>{
  const before=structuredClone(island),g=foundationGeometry(island,860);
  assert.deepEqual(g,foundationGeometry(island,860));assert.deepEqual(island,before);
  assert.notDeepEqual(g.positions,foundationGeometry(island,861).positions);
  assert.equal(foundationGeometry({...island,kind:'iceberg'},860),null);
  const broad=foundationGeometry({...island,foundationWidth:1.8},860);
  assert.deepEqual(g.rings[0],broad.rings[0]);assert.ok(Math.hypot(broad.rings[2][0].x,broad.rings[2][0].y)>Math.hypot(g.rings[2][0].x,g.rings[2][0].y));
  assert.deepEqual(terrainBody(island).geometry,terrainBody({...island,foundationWidth:1.8}).geometry);
  assert.ok(new Set(Array.from(g.colors).map(n=>n.toFixed(3))).size>6);
});

test('map cache retains static geometry across snapshots and releases changed or removed placements',()=>{
  const cache=new TerrainFoundations(),map={seed:860,islands:[island,{...island,id:'coral-a',kind:'coral'}]};
  const first=cache.sync(map),revision=cache.revision;
  assert.equal(first.length,2);assert.equal(cache.sync(structuredClone(map))[0],first[0]);assert.equal(cache.revision,revision);
  const changed=cache.sync({...map,islands:[{...island,z:-1}]});assert.equal(changed.length,1);assert.notEqual(changed[0],first[0]);assert.ok(cache.revision>revision);
  cache.clear();assert.equal(cache.entries.size,0);
});

test('P45 uses the same 24 triangles, per-pixel heights and the exact existing projection',()=>{
  const g=foundationGeometry(island,860),r=foundationRaster(g);
  assert.ok(r.width*r.height<65536,'bounded native raster');assert.equal(r.surface.scale,8);
  assert.deepEqual(foundationProjection({x:3,y:4,z:-6}),{x:6,y:-1});
  let pixels=0,min=Infinity,max=-Infinity;
  for(let i=0;i<r.width*r.height;i++)if(r.pixels[i*4+3]){pixels++;const z=decodeHeight(r.surface.heights,i);min=Math.min(min,z);max=Math.max(max,z);}
  assert.ok(pixels>100);assert.ok(min<seabedLevel(island,860)+.5);assert.ok(max>g.rings[0][0].z-.3);
  assert.ok(!r.clipped);
});

test('all campaign rocks and corals acquire foundations, never floating icebergs',()=>{
  const map=generateBountyMap({index:5,difficulty:'nightmare'}),cache=new TerrainFoundations(),entries=cache.sync(map);
  assert.equal(entries.length,map.islands.filter(o=>o.kind==='rock'||o.kind==='coral').length);
  assert.ok(entries.every(e=>e.geometry.positions.length===216));
  assert.ok(entries.reduce((n,e)=>n+e.geometry.positions.byteLength+e.geometry.colors.byteLength,0)<256*1024);
});

test('native raster keeps outward-facing triangles rather than the back of the base',()=>{
  const positions=new Float32Array([-1,-1,-1,0,-1,-2,1,-1,-1]),colors=new Float32Array(9).fill(.5);
  assert.ok(foundationRaster({positions,colors}).pixels.some((v,i)=>i%4===3&&v===255));
  assert.ok(!foundationRaster({positions:new Float32Array([1,-1,-1,0,-1,-2,-1,-1,-1]),colors}).pixels.some(v=>v));
});

test('P45 culls before rasterization and reuses the water-owned frame without primitive jobs',t=>{
  const browser=installCanvas(t);
  const cache=new TerrainFoundations(),entry=cache.sync({seed:860,islands:[island]})[0],water=new WaterBodyRenderer({useGPU:false});
  const view={width:800,height:600,unit:20,camera:{zoom:1},project:()=>({x:400,y:250}),seaLevelAt:()=>0};
  const body=foundationWaterBody(entry,view);assert.ok(body);let builds=0;
  const raster=body.procedural.raster;body.procedural.raster=()=>{builds++;return raster();};
  const painter={draw(){assert.fail('a foundation never submits primitive jobs');}};
  water.request(painter,null,body);water.request(painter,null,body);assert.equal(builds,1);assert.equal(water.frames.size,1);
  const frame=water.frames.get(water.latest.get(body.id));assert.ok(frame.surface.heights);
  water.prepare([body],null,120);assert.ok(water.fallbacks.get(body.id).below.some((v,i)=>i%4===3&&v>0));assert.equal(water.hasAbove(body),false);
  let buried=0;for(let i=0;i<frame.width*frame.height;i++)if(frame.pixels[i*4+3]&&decodeHeight(frame.surface.heights,i)<=body.seabed){buried++;assert.equal(water.fallbacks.get(body.id).below[i*4+3],0,'bottom pixels are completely transparent');}assert.ok(buried>0);
  body.plane.height=-4;water.prepare([body],null,120);assert.equal(water.hasAbove(body),true,'paused wave/depth edits refresh the CPU fallback');assert.equal(builds,1);
  assert.equal(browser.stats.uploads,4);
  assert.equal(foundationWaterBody(entry,{...view,project:()=>({x:-10000,y:0})}),null);
  water.dispose();
});

test('perspective batches static bases by chunk, preserves picking IDs and disposes old buffers',()=>{
  const cache=new TerrainFoundations(),map={seed:860,islands:[island,{...island,id:'reef-b',x:123}]},entries=cache.sync(map),scene=new THREE.Scene(),material=new THREE.MeshLambertMaterial();
  const batches=new PerspectiveFoundations(scene,material);batches.sync(entries,cache.revision);
  assert.equal(batches.material.transparent,true);assert.equal(batches.material.depthWrite,false,'submerged transparent bases never hide objects behind them');
  assert.equal(batches.chunks.length,1);const mesh=batches.chunks[0];
  assert.equal(mesh.geometry.attributes.position.count,144);assert.equal(mesh.userData.foundationOwners.length,48);
  assert.equal(mesh.geometry.attributes.seabed.count,144);
  assert.equal(mesh.userData.foundationOwners[24].islandId,'reef-b');
  batches.sync(entries,cache.revision);assert.equal(batches.chunks[0],mesh,'same GPU buffers every frame');
  let disposed=false;mesh.geometry.addEventListener('dispose',()=>disposed=true);
  batches.sync(cache.sync({seed:860,islands:[]}),cache.revision);assert.ok(disposed);assert.equal(scene.children.length,0);
  batches.dispose();material.dispose();
});
