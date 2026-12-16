import {LAND_SLAB_THICKNESS} from '../../naval/src/land-surfaces.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {mintWorldTicket} from '../tickets.mjs';

const output=resolve(process.argv[2]??'build/balcony-review/current');
await mkdir(output,{recursive:true});
const directory=resolve(output,'save-'+Date.now()),account='balcony-review';
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
const w=app.world.world,street={x:199.5,y:360.5,z:1.205},covered={...street,x:203.5};
const spawn={id:'balcony-review-rat',type:'rat',floor:6,x:198.5,y:365.5,z:3.06};
let browser;
try{
 assert.equal(w.land.ceiling(street),null);assert(w.land.ceiling(covered)>covered.z);
 for(const p of [street,covered])assert.equal(w.land.ray({...p,z:p.z+1.4},{...spawn,z:spawn.z+1.4}),null);
 const key=[Math.floor(spawn.x/32),Math.floor(spawn.y/32),spawn.floor].join(':');w.spawnIndex.set(key,[...(w.spawnIndex.get(key)??[]),spawn]);
 console.log('Starting isolated P45 mainland review');const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
 const c=app.world.store.createCharacter(account,{name:'Lig Review',sex:'male'});
 const entryPoint=process.argv.includes('--ramp-entry')?{x:170.5,y:379.35,z:-.65+.35*1.855}:street;
 app.world.store.change(account,c.id,d=>{d.position=entryPoint;});
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 const ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();
 assert(entry.token);
 browser=await reviewBrowser(output,{commandTimeoutMs:120000});
 await browser.navigate(base+'/');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));
 await browser.evaluate(`window.addEventListener('error',e=>{window.reviewError=e.error?.stack??e.message;});const logError=console.error;console.error=(...args)=>{const text=args.join(' ');if(text.includes('Shader Error'))window.reviewError=text;logError.apply(console,args);};window.qaBoot=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.qaError=e.message);true`);
 for(let i=0;i<300;i++){const boot=await browser.evaluate('window.qaError||(window.qa?"ready":"")');if(boot==='ready')break;if(boot)throw Error(boot);await new Promise(r=>setTimeout(r,500));}
 assert(await browser.evaluate('Boolean(window.qa?.renderer?.perspectiveActive)'),'aligned world entry');
 const a=w.active(c.id),rows=[];
 // Replay the same camera path even when collision separation nudges the isolated review character.
 await browser.evaluate(`(()=>{
  const r=qa.renderer,frame=r.frame.bind(r),position=r.crewPosition.bind(r);
  r.crewPosition=(actor,...args)=>actor.id===r.selected&&window.reviewPoint?reviewPoint:position(actor,...args);
  window.timings=[];r.skyMode='day';
  r.frame=function(...args){
   const previous=r.perspective.frame,t=performance.now(),result=frame(...args);
   if(r.perspective.frame!==previous&&r.perspective.sceneReady)timings.push([t,performance.now()-t]);
   return result;
  };return true;
 })()`);
 await browser.wait(()=>browser.evaluate('qa.renderer.worldLights.field.roofs && qa.renderer.worldLights.gpu.proxy.count>0'));
 for(let i=0;i<=16;i++){
  const p={...street,x:street.x+i/4};w.place(a,p);
  if(i===0){
   // Cold ramp entry teleports into another spawn sector. Observe a post-activation snapshot.
   const afterThink=w.nextThink+.2;
   await browser.evaluate(`window.reviewPoint=${JSON.stringify(p)};true`);
   await browser.wait(()=>browser.evaluate(`qa.state.time>=${afterThink}&&qa.renderer.perspective.sceneReady`));
  }
  rows.push(await browser.evaluate(`(async()=>{
   window.reviewPoint=${JSON.stringify(p)};timings.length=0;
   const r=qa.renderer,v=r.perspective,f=r.worldLights.field;
   while(timings.length<5)await new Promise(ok=>requestAnimationFrame(ok));
   return {samples:timings.slice(0,5),x:v.frame.playerWorld.x,first:v.floorVisibility.first,
    monster:qa.state.monsters.some(m=>m.id==='balcony-review-rat'),renderedRat:Boolean(v.crews.get('balcony-review-rat')?.visible),
    casterCount:r.worldLights.gpu.proxy.count,roofCaster:f.roofs.some(b=>203.5>=b[0]&&203.5<b[0]+b[2]&&360.5>=b[1]&&360.5<b[1]+b[3]),sun:v.sun.shadow.intensity};
  })()`));
  assert(Math.abs(rows.at(-1).x-p.x)<.01);
  if(i===0||i===16)console.log('Endpoint',rows.at(-1));
  if(i===0||i===16)await browser.screenshot(i?'under-awning':'street');
 }
 const quantiles=values=>{values.sort((a,b)=>a-b);return {p50:values[Math.floor(values.length*.5)],p95:values[Math.floor(values.length*.95)]};};
 const report={cpuMs:quantiles(rows.flatMap(r=>r.samples.map(s=>s[1]))),intervalMs:quantiles(rows.flatMap(r=>r.samples.slice(1).map((s,i)=>s[0]-r.samples[i][0]))),rows};
 await writeFile(resolve(output,'walk.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({cpu:report.cpuMs,interval:report.intervalMs,ends:[rows[0],rows.at(-1)]}));
 if(!process.argv.includes('--baseline')){
  for(const row of [rows[0],rows.at(-1)]){assert(row.monster&&row.renderedRat);assert.equal(row.first,0);assert(row.roofCaster&&row.casterCount>0&&row.sun>0);}
  assert.throws(()=>w.interactions.attack(a,spawn.id),/floor/);
  const measureCover=async(sewer)=>browser.evaluate(`(async()=>{
   const sewer=${sewer};
   const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js');
   const r=qa.renderer,v=r.perspective,gl=v.renderer,rat=v.crews.get('balcony-review-rat');
   const caster=r.worldLights.gpu.proxy,matrix=new T.Matrix4(),p=new T.Vector3();
   const roof=!sewer&&r.worldLights.field.roofs.find(b=>203.5>=b[0]&&203.5<b[0]+b[2]&&360.5>=b[1]&&360.5<b[1]+b[3]);
   let casts=false;
   for(let i=0;roof&&i<caster.count;i++){
    caster.getMatrixAt(i,matrix);p.setFromMatrixPosition(matrix);
    if(Math.abs(p.x-roof[0]-roof[2]/2)<.01&&Math.abs(-p.z-roof[1]-roof[3]/2)<.01&&Math.abs(p.y-roof[4]+${LAND_SLAB_THICKNESS}/2)<.01){casts=true;break;}
   }
   const old=gl.getRenderTarget(),target=new T.WebGLRenderTarget(v.width,v.height),cut=v.occlusion.uniforms.cameraCutTarget.value;
   const on=cut.w,read=()=>{gl.setRenderTarget(target);gl.render(v.scene,v.camera);const data=new Uint8Array(v.width*v.height*4);gl.readRenderTargetPixels(target,0,0,v.width,v.height,data);return data;};
   const changed=(a,b)=>{let count=0;for(let i=0;i<a.length;i+=4)if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>2)count++;return count;};
   const room=v.occlusion.room.bounds,mode=room.w;
   try{
    const lit=read();room.w=0;const openedPixels=changed(lit,read());room.w=mode;
    let ratPixels=0;
    if(rat?.visible){rat.visible=false;ratPixels=changed(lit,read());rat.visible=true;}
    cut.w=0;
    return {mode,ratPixels,openedPixels,cutawayPixels:changed(lit,read()),casts,roofTiles:sewer?null:v.occlusion.room.tiles.filter(n=>n===255).length};
   }finally{cut.w=on;room.w=mode;gl.setRenderTarget(old);target.dispose();}
  })()`);
  const house=await measureCover(false);
  console.log('House',house);assert(house.mode===1&&house.casts&&house.openedPixels>1000&&house.ratPixels>0);
  const sewer={x:153.5,y:372.5,z:-.65};w.place(a,sewer);
  await browser.evaluate(`window.reviewPoint=${JSON.stringify(sewer)};true`);
  await browser.wait(async()=>{
   const result=await browser.evaluate('({error:window.reviewError,floor:qa.renderer.floorVisibility.floor,ready:qa.renderer.perspective.sceneReady,chunks:qa.renderer.perspective.coast.world.stats.chunks,mode:qa.renderer.perspective.occlusion.room.bounds.w})');
   if(result.error)throw Error(result.error);
   return result.floor===8&&result.ready&&result.chunks>0&&result.mode===2;
  });
  await browser.evaluate('new Promise(resolve=>setTimeout(resolve,1800))');
  await browser.screenshot('sewer');
  const underground=await measureCover(true);console.log('Sewer',underground);
  await writeFile(resolve(output,'pixels.json'),JSON.stringify({house,underground}));
  assert(underground.mode===2&&underground.openedPixels>1000);
  // The lower storey owns this ramp all the way up to the lip.
  const ramp=w.land.geometry.index.stairs.find(r=>r[0]===170&&r[1]===379&&r[9]===8);
  assert(ramp);
  const observer={id:'ramp-review-sheep',type:'sheep',floor:7,x:168.5,y:379.5,z:1.205};
  const sector=[Math.floor(observer.x/32),Math.floor(observer.y/32),7].join(':');
  w.spawnIndex.set(sector,[...(w.spawnIndex.get(sector)??[]),observer]);
  const landing={x:170.5,y:380.25,z:1.205};
  const rampPoint=t=>({x:170.5,y:379+t,z:ramp[4]+ramp[7]*t});
  const passage=[];
  for(const point of [landing,rampPoint(.95),rampPoint(.65),rampPoint(.35),rampPoint(.05),rampPoint(.65),landing]){
   w.place(a,point);
   const floor=a.groundSurface.floor;
   await browser.evaluate(`window.reviewPoint=${JSON.stringify(point)};true`);
   await browser.wait(()=>browser.evaluate(`qa.renderer.floorVisibility.floor===${floor}&&qa.renderer.perspective.sceneReady&&qa.renderer.perspective.crews.get('ramp-review-sheep')?.visible&&Math.abs(qa.renderer.perspective.frame.playerWorld.y-${point.y})<.02`));
   if(!passage.length){
    // The previous fixture teleports from the sewer. Let the landing's sun region finish first.
    await browser.wait(()=>browser.evaluate(`(()=>{const region=qa.renderer.worldLights.gpu.shadowRegion;return region&&Math.abs(region.x-170.5)<=6&&Math.abs(region.y-380.25)<=6;})()`));
    await browser.wait(()=>browser.evaluate(`[...qa.renderer.perspective.coast.world.regions.values()].some(r=>r.chunks.some(m=>{const b=m.userData.support;return b&&b.x<=170.5&&b.x+16>170.5&&b.z<=-379.5&&b.z+16>-379.5;}))&&qa.renderer.perspective.coast.world.scenery.chunks.length>0`));
   }
   const row=await browser.evaluate(`(async()=>{
    const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),v=qa.renderer.perspective,g=qa.renderer.worldLights.gpu;
    const sheep=v.crews.get('ramp-review-sheep'),gl=v.renderer,old=gl.getRenderTarget();
    const target=new T.WebGLRenderTarget(480,270);
    let pixels=0;
    try{
     const read=()=>{gl.setRenderTarget(target);gl.render(v.scene,v.camera);const a=new Uint8Array(480*270*4);gl.readRenderTargetPixels(target,0,0,480,270,a);return a;};
     const on=read();sheep.visible=false;const off=read();
     for(let i=0;i<on.length;i+=4)if(Math.max(Math.abs(on[i]-off[i]),Math.abs(on[i+1]-off[i+1]),Math.abs(on[i+2]-off[i+2]))>2)pixels++;
    }finally{sheep.visible=true;gl.setRenderTarget(old);target.dispose();}
    const scenery=v.coast.world.scenery.chunks;
    window.reviewScenery??=new Set(scenery.map(m=>m.uuid));
    const retained=scenery.filter(m=>window.reviewScenery.has(m.uuid)).length;
    const mesh=[...v.coast.world.regions.values()].flatMap(r=>r.chunks).find(m=>{const b=m.userData.support;return b&&b.x<=170.5&&b.x+16>170.5&&b.z<=-379.5&&b.z+16>-379.5;});
    return {floor:v.floorVisibility.floor,mesh:mesh?.uuid,scenery:scenery.length,pixels,retained,shadow:g.proxy.count,strength:v.sun.shadow.intensity,sun:v.sun.intensity,ambient:v.hemi.intensity,target:v.sun.target.position.toArray(),cutaway:v.occlusion.room.bounds.w};
   })()`);
   console.log('Ramp',point,row);assert(row.pixels>0&&row.retained>0&&row.mesh&&row.strength>0&&row.shadow>0);
   if(passage.length){
    assert.equal(row.mesh,passage[0].mesh);
    assert.deepEqual(row.target,passage[0].target);
    assert.equal(row.strength,passage[0].strength);
    assert.equal(row.sun,passage[0].sun);
    assert.equal(row.ambient,passage[0].ambient);
   }
   if(floor===8)assert.equal(row.cutaway,0);
   passage.push(row);
   if(passage.length===4)await browser.screenshot('ramp-descent');
  }
  assert(passage.some(r=>r.floor===8)&&passage[0].floor===7);
  assert.equal(await browser.evaluate('window.reviewError??null'),null);
  await writeFile(resolve(output,'ramp.json'),JSON.stringify(passage,null,2));
 }
}finally{await browser?.close();await app.close();}
