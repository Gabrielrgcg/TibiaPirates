import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {RigPrototype} from '../src/rig-prototype.mjs';
import {rigPreviewModels} from '../src/rig-models.mjs';
import {createTentacleModel} from '../src/tentacle-animation.mjs';
import {SurfacePainter} from '../../naval/src/renderer.mjs';
import {compileSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {surfaceModelAtPose,renderSurfacePose} from '../../naval/src/surface-pose.mjs';
import {BrowserWorker} from '../../naval/test/helpers/worker.mjs';
import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
const json=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)));
const source=createTentacleModel(),hash=r=>createHash('sha256').update(r.pixels).digest('hex');
const poseFor=(arm,revision)=>({kind:'tentacle',clip:'rig',time:0,revision,points:arm.points.map(p=>({x:p.x-arm.root.x,y:p.y-arm.root.y,z:p.z-arm.root.z}))});

test('workshop reuses intact source art and produces visible body, hull and posed arms',()=>{
  const kraken=json('../assets/creatures.json')['sea-kraken'],ships=json('../../naval/assets/models.json'),before=JSON.stringify([source,kraken,ships]);
  const models=rigPreviewModels(source,kraken,ships),rig=new RigPrototype();
  for(const [name,model] of Object.entries(models)){
    const posed=name==='rig-arm'?surfaceModelAtPose(model,poseFor(rig.arms[0],'0')):model;
    const raster=renderSurfacePose(compileSurfaceModel(posed),0);
    assert.equal(raster.clipped,false,name);assert.ok(raster.ids.some(id=>id>0),name);
  }
  assert.equal(JSON.stringify([source,kraken,ships]),before);
});
test('real worker poses independent arms identically to synchronous rendering and reports cost',async t=>{
  const worker=new BrowserWorker(new URL('../../naval/src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
  const message=()=>new Promise((ok,fail)=>{worker.onmessage=e=>ok(e.data);worker.onerror=fail;});
  let reply=message();worker.postMessage({models:{'rig-arm':source}});await reply;
  const rig=new RigPrototype();rig.setArmCount(8);rig.step(1/60);
  const jobs=rig.arms.slice(0,2).map(a=>({key:'pose:'+a.id,kind:'rig-arm',angle:0,slots:['arm:rig:'+a.id],pose:poseFor(a,'arm:'+a.id)}));
  let remaining=jobs;const results=[];
  while(remaining.length){reply=message();worker.postMessage({jobs:remaining});const batch=await reply;assert.ok(batch.images.length>0);results.push(...batch.images);remaining=batch.deferred;}
  assert.equal(results.length,jobs.length);
  for(let i=0;i<jobs.length;i++){
    const image=renderSurfacePose(compileSurfaceModel(surfaceModelAtPose(source,jobs[i].pose)),0);
    assert.equal(hash(results[i]),hash(image));assert.ok(results[i].rasterMs>=0);
  }
  assert.notEqual(hash(results[0]),hash(results[1]));
});
test('independent poses use bounded caches and keep one completed fallback per arm',t=>{
  const browser=installCanvas(t),costs=[],painter=new SurfacePainter({'rig-arm':source},false,{onRaster:ms=>costs.push(ms)});t.after(()=>painter.dispose());
  const rig=new RigPrototype();rig.setArmCount(8);rig.step(1/60);
  for(let n=0;n<4;n++)for(const arm of rig.arms)painter.draw(browser.context,'rig-arm',0,400,400,1,1,'arm:rig:'+arm.id,'rig-animation',poseFor(arm,`${arm.id}:${n}`));
  assert.equal(painter.tentacleKeys.size,24);assert.equal(painter.fallbacks.size,8);assert.equal(costs.length,32);
  assert.equal(new Set([...painter.fallbacks.values()].map(f=>f.image)).size,8);
});
