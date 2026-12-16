import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {applyShipLayout} from '../src/naval-core.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve(process.argv[2]??'build/mortar-streaming'),name='pirate-heavy-mortar';
const armed=defaultLayout('caravel'),empty=structuredClone(armed);
empty.fittings=empty.fittings.filter(f=>f.model!==name);
await mkdir(output,{recursive:true});
async function check(initial){
 const app=createShipWarsServer({matchOptions:{bots:false,shipLoadouts:{azure:{layout:initial?armed:empty},coral:{layout:empty}}}});
 const folder=resolve(output,initial?'present-on-entry':'spawned');await mkdir(folder,{recursive:true});
 let browser;const report={initial};
 try{
  const original=app.server.listeners('request')[0];app.server.removeListener('request',original);
  let served=0;
  app.server.on('request',(req,res)=>{
   if(req.url.includes('/'+name+'.glb'))served++;
   if(req.url!=='/__mortar_test')return original(req,res);
   res.setHeader('Content-Type','text/html');res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body,#mount{margin:0;height:100%}</style><div id="mount"></div><script type="module">
   import {mountShipWars} from '/src/avatar-client.mjs';window.game=await mountShipWars({element:document.querySelector('#mount'),presentation:{quality:'low',adaptive:false},maxFps:30});</script>`);
  });
  const {port}=await app.listen(0);
  browser=await reviewBrowser(folder);await browser.send('Network.enable');await browser.send('Network.setCacheDisabled',{cacheDisabled:true});
  const count=()=>browser.events.filter(e=>e.method==='Network.requestWillBeSent'&&new URL(e.params.request.url).pathname.endsWith('/'+name+'.glb')).length;
  await browser.navigate('http://127.0.0.1:'+port+'/__mortar_test');
  await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('[data-hero=adventurer]:not(:disabled)'))"));
  await browser.evaluate("document.querySelector('[data-hero=adventurer]').click();document.querySelector('[data-confirm-hero]').click();true");
  await browser.wait(()=>browser.evaluate("Boolean(window.game?.state?.phase==='live'&&game.renderer.equipment)"));
  // The first connection starts a fresh match. Hold its vessels at their test berths.
  const match=app.match,[first,second]=match.ships;
  match.step=dt=>{match.time+=dt;};
  for(const [i,s] of match.ships.entries()){s.x=367;s.y=252+6*i;s.heading=0;s.vx=s.vy=s.heave=0;for(const sail of s.sails)sail.deployment=0;}
  if(!initial){
   report.empty=count();assert.equal(report.empty,0);assert.equal(served,0);
   applyShipLayout(first,armed,1);
  }
  await browser.wait(()=>browser.evaluate("Boolean(game.renderer.equipment.completedImages.get('azure:mortar'))"));
  report.first=count();assert.equal(report.first,1);assert.equal(served,1);
  if(!initial){
   applyShipLayout(second,armed,2);
   first.mortars[0].pitch=1.1;second.mortars[0].pitch=.75;
   await browser.wait(()=>browser.evaluate("Boolean(game.renderer.equipment.completedImages.get('coral:mortar'))"));
   report.second=count();assert.equal(report.second,1);
   await browser.evaluate(`(async()=>{
    const r=game.renderer,T=await import('/vendor/three/three.module.min.js');
    const [a,b]=game.state.ships,point={x:(a.x+b.x)/2-1,y:(a.y+b.y)/2-.9,z:1.3};
    const position={x:point.x+5,y:point.y-6,z:6},camera=new T.PerspectiveCamera();
    camera.position.set(position.x,position.z,-position.y);camera.lookAt(point.x,point.z,-point.y);
    await r.setCameraMode('third');r.cinematicView={target:point,position,rotation:camera.quaternion,opacity:1};return true;
   })()`);
   await browser.wait(()=>browser.evaluate("['azure','coral'].every(id=>game.renderer.equipment.instances.get('view:'+id+':mortar')?.root.parent)"));
   const inspect=()=>browser.evaluate(`(async()=>{
    const {createCaravelBlueprint,localToWorld}=await import('/src/naval-core.mjs');
    const e=game.renderer.equipment;
    return game.state.ships.map(s=>{
     const root=e.instances.get('view:'+s.id+':mortar').root,pivot=root.getObjectByName('BarrelPivot'),part=createCaravelBlueprint(s).find(p=>p.kind==='pirate-heavy-mortar'),p=localToWorld(s,part);
     const maps=new Set();let triangles=0;root.traverse(o=>{if(o.isMesh){maps.add(o.material.map);triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});
     return {id:s.id,rotation:pivot.rotation.z,pivot:pivot.position.toArray(),scale:root.scale.toArray(),textures:[...maps].map(m=>[m.image.width,m.image.height]),triangles,deckError:Math.hypot(root.position.x-p.x,root.position.y-part.z-(s.heave??0),root.position.z+p.y),visible:root.visible};
    });
   })()`);
   report.models=await inspect();
   for(const m of report.models){assert.equal(m.triangles,1972);assert.equal(m.textures.length,7);assert.ok(m.textures.every(([w,h])=>w>0&&h>0));assert.deepEqual(m.scale,[1,1,1]);assert.ok(m.deckError<.15);assert.ok(m.visible);}
   await browser.screenshot('two-mortars');
   first.mortars[0].pitch=.8;
   await browser.wait(()=>browser.evaluate("Math.abs(game.renderer.equipment.instances.get('view:azure:mortar').root.getObjectByName('BarrelPivot').rotation.z-(.8-78*Math.PI/180))<.01"));
   const [a,b]=await inspect();assert.ok(Math.abs((a.rotation-report.models[0].rotation)+.3)<.01);assert.equal(b.rotation,report.models[1].rotation);
   report.barrelDelta=[a.rotation-report.models[0].rotation,b.rotation-report.models[1].rotation];
   await browser.screenshot('one-barrel-lowered');
   await browser.evaluate(`(async()=>{
    const r=game.renderer,T=await import('/vendor/three/three.module.min.js'),root=r.equipment.instances.get('view:azure:mortar').root;
    const eye=root.position.clone().add(new T.Vector3(1.25,1.35,1.6)),camera=new T.PerspectiveCamera();
    camera.position.copy(eye);camera.lookAt(root.position.clone().add(new T.Vector3(0,.52,0)));
    r.cinematicView={target:{x:root.position.x,y:-root.position.z,z:root.position.y+.52},position:{x:eye.x,y:-eye.z,z:eye.y},rotation:camera.quaternion,opacity:1};
    return true;
   })()`);
   await browser.wait(()=>browser.evaluate("game.renderer.perspective.camera.position.distanceTo(game.renderer.equipment.instances.get('view:azure:mortar').root.position)<3"));
   await browser.screenshot('launcher-on-deck');
  }
  assert.equal(count(),1);assert.equal(served,1);
  assert.deepEqual(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text),[]);
  report.served=served;report.passed=true;
 }catch(error){
  report.failure=error.stack;
  if(browser){
   report.state=await browser.evaluate("window.game&&({camera:game.renderer.cameraError,models:[...game.renderer.equipment.assets.keys()],images:[...game.renderer.equipment.completedImages.keys()],instances:[...game.renderer.equipment.instances.keys()],ships:game.state.ships.map(s=>({id:s.id,x:s.x,y:s.y,mortars:s.mortars}))})").catch(()=>null);
   report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);
   await browser.screenshot('failure').catch(()=>{});
  }
  throw error;
 }
 finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
 console.log(report);
}
await check(false);await check(true);
