import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {compileSurfaceModel,renderSurfaceModel,animateCreatureModel} from '../../naval/src/surface-compat.mjs';
import {compileSurfaceModel as legacyCompile,renderSurfaceModel as legacyRender} from '../../naval/vendor/tibiacraft/surface-renderer.mjs';
import {BrowserWorker} from '../../naval/test/helpers/worker.mjs';
import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
import {FishingRenderer} from '../src/renderer.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url))),hash=r=>createHash('sha256').update(r.pixels).digest('hex');

test('sea creatures draw before every boat deck and fitting',t=>{
  const browser=installCanvas(t),f=new FishingExpedition(),a=f.join('p'),ship=f.ships[0];
  f.creatures=[f.creatures[0]];Object.assign(f.creatures[0],{x:ship.x,y:ship.y});
  const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
  const order=[];r.painter.draw=(_ctx,kind)=>order.push(kind.startsWith('sea-')?'fish':'fitting');r.drawDeck=()=>order.push('deck');
  r.update(f.snapshot(),a.id);r.frame(r.received);
  assert.ok(order.includes('fish'));assert.ok(order.includes('deck'));assert.ok(order.indexOf('fish')<order.indexOf('deck'));
  assert.equal(order.slice(order.indexOf('deck')).includes('fish'),false);
});

test('slow workers retain an animated creature across pose changes and raster eviction',t=>{
  const browser=installCanvas(t);let worker;
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m){this.messages.push(m);}terminate(){}};
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'Worker',previous);else delete globalThis.Worker;});
  const r=new FishingRenderer(browser.makeCanvas(),{}, {'sea-bluefin-tuna':models['sea-bluefin-tuna']});t.after(()=>r.dispose());
  const p=r.painter,slot='creature:tuna',family='sea-bluefin-tuna';
  p.draw(r.ctx,family+':0',0,300,300,1,1,slot,family);p.flush();
  const job=worker.messages[1].jobs[0];worker.onmessage({data:{images:[{...job,...renderSurfaceModel(p.models.get(job.kind),job.angle)}]}});
  const fallback=p.fallbacks.get(slot).image;
  for(let i=0;i<200;i++)p.store('unrelated:'+i,renderSurfaceModel(p.models.get('repair-chest'),i));
  assert.equal(p.cache.has(job.key),false);
  const draws=[];browser.context.drawImage=image=>draws.push(image);
  for(let phase=0;phase<12;phase++){p.draw(r.ctx,family+':'+phase%4,phase+1,300,300,1,1,slot,family);p.flush();}
  assert.equal(draws.length,12);assert.ok(draws.every(image=>image===fallback));
  assert.equal(p.pending.size,1);assert.ok(p.fallbacks.size<=64);
});
test('all twenty original models render without clipping at saved and intermediate headings',()=>{assert.equal(Object.keys(models).length,20);for(const [id,m]of Object.entries(models)){const c=compileSurfaceModel(m);for(const angle of [0,22.7,45,90,135,180,225,270,315]){const r=renderSurfaceModel(c,angle);assert.equal(r.clipped,false,id+' '+angle);assert.ok(r.ids.some(x=>x>0),id);}}});

test('the rendered fish nose points along its physical swimming heading',()=>{
  const m=models['sea-bluefin-tuna'],compiled=compileSurfaceModel(m),nose=m.scene.parts.findIndex(p=>p.name==='Pointed head')+1;
  for(const degrees of [0,22.7,90,180,271]){
    const r=renderSurfaceModel(compiled,degrees);let x=0,y=0,count=0;
    for(let i=0;i<r.ids.length;i++)if(r.ids[i]===nose){x+=i%r.width+.5;y+=Math.floor(i/r.width)+.5;count++;}
    assert.ok(count>0);const dx=x/count-m.options.x,dy=-(y/count-m.options.y),heading=degrees*Math.PI/180;
    assert.ok(dx*Math.cos(heading)+dy*Math.sin(heading)>30);
    assert.ok(Math.abs(Math.atan2(Math.sin(Math.atan2(dy,dx)-heading),Math.cos(Math.atan2(dy,dx)-heading)))<.15);
  }
});
test('profile masks retain shaped fins, cylinders are analytic and animation changes anatomy poses',()=>{const m=models['sea-narwhal'];assert.ok(m.scene.parts.some(p=>p.kind==='Cylinder'));const c=compileSurfaceModel(m);assert.notEqual(hash(renderSurfaceModel(c,13)),hash(renderSurfaceModel(c,13.7)));const source=models['sea-bluefin-tuna'];assert.notEqual(hash(renderSurfaceModel(compileSurfaceModel(animateCreatureModel(source,0)),20)),hash(renderSurfaceModel(compileSurfaceModel(animateCreatureModel(source,1)),20)));const altered=structuredClone(source);altered.scene.parts.forEach(p=>delete p.profile);assert.notEqual(hash(renderSurfaceModel(compileSurfaceModel(source),20)),hash(renderSurfaceModel(compileSurfaceModel(altered),20)));});
test('legacy ship models retain identical pixels through the compatibility layer',()=>{const m=JSON.parse(readFileSync(new URL('../../naval/assets/models.json',import.meta.url)))['caravel-bow'];assert.equal(hash(renderSurfaceModel(compileSurfaceModel(m),22.7)),hash(legacyRender(legacyCompile(m),22.7)));});
test('animated fins, flukes and tentacles remain inside the model canvas at arbitrary headings',()=>{for(const [id,m]of Object.entries(models))for(const phase of [1,3]){const c=compileSurfaceModel(animateCreatureModel(m,phase));for(const angle of [22.7,91.5,183.4,271])assert.equal(renderSurfaceModel(c,angle).clipped,false,id+' '+phase+' '+angle);}});
test('real raster worker and synchronous rendering agree for profiled cylinder creatures',async t=>{const worker=new BrowserWorker(new URL('../../naval/src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());const message=()=>new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=reject;});let reply=message();worker.postMessage({models:{narwhal:models['sea-narwhal']}});await reply;reply=message();worker.postMessage({jobs:[{key:'narwhal:22.7',kind:'narwhal',angle:22.7,slots:['test']}]});const result=(await reply).images[0];assert.equal(hash(result),hash(renderSurfaceModel(compileSurfaceModel(models['sea-narwhal']),22.7)));});
