import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../mainland.mjs';
import {surfaceHeight} from '../src/land-world.mjs';
import {reviewBrowser} from './review-browser.mjs';

// Runs only on this verifier's isolated server; no editor or live preview state is changed.
async function gallery(){
 window.outfitReview={ready:false};
 try{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),{OutfitModelLibrary}=await import('/pirates/modules/naval/src/outfit-models.mjs'),{OUTFIT_MODELS}=await import('/pirates/modules/naval/src/outfit-catalog.mjs');
  const library=new OutfitModelLibrary({base:new URL('/pirates/modules/naval/assets/pirates/',location.href),outfitBase:new URL('/pirates/modules/naval/assets/outfits/',location.href)}),renderer=new T.WebGLRenderer({antialias:false});
  renderer.setSize(1440,1000);renderer.setClearColor(0x18333f);document.body.append(renderer.domElement);
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-8.5,8.5,11.2,-.6,.1,50);camera.position.z=20;scene.add(new T.HemisphereLight(0xffffff,0x607080,2));const sun=new T.DirectionalLight(0xffffff,2);sun.position.set(-4,12,8);scene.add(sun);
  const entries=[],checks=[];let clock=0;
  const actor=(id,clip)=>({heroId:'corsair',character:{outfit:{looktype:id,head:78,body:68,legs:58,feet:38,addons:3}},moving:clip==='Walk'||clip==='Run',running:clip==='Run',moveSpeed:clip==='Run'?4.2:2.65,jumping:clip==='Jump',jumpId:1,lift:clip==='Jump'?1:0});
  for(const [i,id]of Object.keys(OUTFIT_MODELS).map(Number).entries()){
   outfitReview.loading=id;const start=performance.now(),asset=await library.prepare('outfit:'+id),instance=library.create('outfit:'+id),check={looktype:id,loadMs:performance.now()-start,clips:{}};
   instance.root.position.set((i%8-3.5)*2.1,(5-Math.floor(i/8))*1.85,0);instance.root.rotation.y=.28;scene.add(instance.root);
   for(const clip of asset.clips){
    clock+=3000;instance.update(actor(id,null),clock);const start=clock+1,a=actor(id,clip.name);instance.update(a,start);let movement=0;
    const leg=instance.rest.find(r=>r.bone.name==='LeftLeg');
    for(let sample=0;sample<12;sample++){
     instance.update(a,start+clip.duration*sample/12*1000);movement=Math.max(movement,leg.bone.quaternion.angleTo(leg.quaternion));
     for(const rest of instance.rest)if(rest.bone!==instance.hip&&rest.bone.position.distanceTo(rest.position)>1e-6)throw Error(id+' '+clip.name+' stretches '+rest.bone.name);
     const count=instance.mesh.geometry.attributes.position.count,stride=Math.max(1,Math.floor(count/256)),p=new T.Vector3();
     for(let v=0;v<count;v+=stride){instance.mesh.getVertexPosition(v,p);if(!p.toArray().every(Number.isFinite)||p.length()>5)throw Error(id+' '+clip.name+' has unbounded skinned geometry');}
    }
    if(movement<.1)throw Error(id+' '+clip.name+' does not articulate the leg');check.clips[clip.name]={legMotion:movement};clock=start+clip.duration*1000;
   }
   entries.push({id,instance});checks.push(check);
  }
  const pose=clip=>{clock+=4000;for(const e of entries){e.instance.update(actor(e.id,null),clock);e.instance.update(actor(e.id,clip),clock+1);e.instance.update(actor(e.id,clip),clock+(clip==='Jump'?600:160));}renderer.render(scene,camera);};
  outfitReview.checks=checks;outfitReview.pose=pose;outfitReview.dispose=()=>{for(const e of entries)e.instance.dispose();library.dispose();renderer.dispose();renderer.forceContextLoss();};pose(null);outfitReview.ready=true;
 }catch(error){outfitReview.error=error.stack;}
}

const output=resolve(process.argv[2]??'build/outfit-animation-review/browser');await mkdir(output,{recursive:true});
const mainland=loadMainland({enabled:true}),app=await createPiratesDev({directory:resolve(output,'private-dev'),mainland,forcePrototype:false}),report={};let browser;
const handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{
 if(req.url==='/__outfit-locomotion'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end('<!doctype html><style>html,body{margin:0;background:#18333f}</style><script type=module>('+gallery.toString()+')()</script>');}return handler(req,res);
});
try{
 const address=await app.listen(0),base='http://127.0.0.1:'+address.port;browser=await reviewBrowser(output,{args:['--disable-component-update','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const wait=async(expression,timeout=120000)=>{const deadline=Date.now()+timeout;while(Date.now()<deadline){if(await browser.evaluate(expression))return;await new Promise(r=>setTimeout(r,200));}throw Error('Timed out: '+expression);};
 const click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled)`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const key=(key,code,down,modifiers=0)=>browser.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key,code,modifiers,windowsVirtualKeyCode:code==='Space'?32:code==='ShiftLeft'?16:key.toUpperCase().charCodeAt(0)});
 if(!process.argv.includes('--controls-only')){
 await browser.navigate(base+'/__outfit-locomotion');await wait('window.outfitReview?.ready||window.outfitReview?.error');assert.equal(await browser.evaluate('outfitReview.error??null'),null);
 report.outfits=await browser.evaluate('outfitReview.checks');assert.equal(report.outfits.length,48);console.log('All 48 outfits: complete Walk/Run/Jump cycles, bounded skin and fixed joints passed.');
 for(const clip of [null,'Walk','Run','Jump']){await browser.evaluate(`outfitReview.pose(${JSON.stringify(clip)})`);await browser.screenshot('all-outfits-'+(clip??'Idle'));}await browser.evaluate('outfitReview.dispose()');
 }
 await browser.navigate(base+'/');await wait("Boolean(document.querySelector('.outfit-wardrobe'))");await click('#local-outfit');await wait("Boolean(document.querySelector('.outfit-wardrobe [data-save]')&&!document.querySelector('.outfit-wardrobe [data-save]').disabled)");
 await browser.evaluate("const select=document.querySelector('[data-look]');select.value='128';select.dispatchEvent(new Event('change',{bubbles:true}));");await wait("!document.querySelector('.outfit-wardrobe [data-save]').disabled");await click('.outfit-wardrobe [data-save]');
 await browser.evaluate(`(async()=>{const {MarineRenderer}=await import('/pirates/modules/naval/src/marine-renderer.mjs'),prepare=MarineRenderer.prototype.prepareMap;MarineRenderer.prototype.prepareMap=async function(...args){window.motionRenderer=this;return prepare.apply(this,args);};const {OutfitModelInstance}=await import('/pirates/modules/naval/src/outfit-models.mjs'),update=OutfitModelInstance.prototype.update;OutfitModelInstance.prototype.update=function(actor,now){if(actor.id!==undefined&&actor.id===window.motionRenderer?.selected&&actor.character?.outfit?.looktype===128)window.motionPlayer={instance:this,actor,now};return update.call(this,actor,now);};})()`);
 await browser.evaluate("[...document.querySelectorAll('.pirates-mode')].find(e=>e.querySelector('h2')?.textContent==='Naval PvP').querySelector('.pirates-train').click()");await click('[data-hero=corsair]');await click('[data-confirm-hero]');await wait('Boolean(window.motionRenderer?.state?.publicMatch&&!document.querySelector(".voyage-loading"))');console.log('Training controls mounted.');
 const entry=[...app.gateway.active.values()].find(e=>e.training),world=entry.match,a=world.crew.find(a=>a.playerId&&!a.bot),city=JSON.parse(await readFile('assets/map/mainland/waypoints.json')).find(c=>c.id==='thais');assert.ok(a);world.bots=false;
 await browser.evaluate("document.querySelector('.sw-ocean').focus()");await key('c','KeyC',true);await key('c','KeyC',false);await wait('Boolean(window.motionPlayer&&motionRenderer.perspective)');console.log('Third person and selected outfit ready.');
 const candidates=world.land.geometry.query(city.view.x-25,city.view.y-25,city.view.x+25,city.view.y+25).surfaces.filter(s=>s.r[9]===7).map(s=>({x:s.r[0]+.5,y:s.r[1]+.5,z:surfaceHeight(s.r,s.r[0]+.5,s.r[1]+.5)}));
 const point=candidates.find(p=>world.land.clearance(p)&&[[1,0],[-1,0],[0,1],[0,-1]].every(([x,y])=>{let q=p;for(let i=0;i<30;i++)q=world.land.move(q,{x,y},1/30,2.65).point;return Math.hypot(q.x-p.x,q.y-p.y)>2.5;}));assert.ok(point,'isolated fixture needs an open street');
 const support=world.land.support(point);a.terrainSupport=support.id;a.groundSurface={id:support.id,floor:support.floor};a.flight=a.water=a.supportLocal=null;a.supportShipId=null;world.heroRuntime.sync(a,point);
 await wait('Boolean(motionPlayer.actor.terrainSupport&&motionRenderer.landClient.world&&!motionPlayer.actor.landLoading)');await browser.evaluate("document.querySelector('.sw-ocean').focus()");console.log('Mainland fixture and controls ready.');
 const state=()=>browser.evaluate("({clip:motionPlayer.instance.animator.clip,point:motionPlayer.actor.worldPosition,hip:motionPlayer.instance.hip.position.toArray(),leg:motionPlayer.instance.mesh.skeleton.getBoneByName('LeftLeg').quaternion.toArray()})");
 const changedPose=pose=>`JSON.stringify(motionPlayer.instance.mesh.skeleton.getBoneByName('LeftLeg').quaternion.toArray())!==${JSON.stringify(JSON.stringify(pose.leg))}`;
 for(let attempt=0;attempt<40;attempt++){await key('w','KeyW',true);if(await browser.evaluate("motionPlayer.actor.moving&&motionPlayer.instance.animator.clip==='Walk'"))break;await new Promise(r=>setTimeout(r,100));}await wait("motionPlayer.actor.moving&&motionPlayer.instance.animator.clip==='Walk'",10000);const first=await state();await wait(changedPose(first),10000);report.walk=await state();assert.notDeepEqual(first.leg,report.walk.leg);assert.ok(Math.hypot(report.walk.point.x-first.point.x,report.walk.point.y-first.point.y)>.01);console.log('Normal walking passed.');
 await key('Shift','ShiftLeft',true,8);await wait("motionPlayer.actor.running&&motionPlayer.instance.animator.clip==='Run'");const run=await state();await wait(changedPose(run),10000);report.run=await state();assert.notDeepEqual(run.leg,report.run.leg);await browser.screenshot('land-run');await key('w','KeyW',false,8);await key('Shift','ShiftLeft',false);console.log('Normal running passed.');
 await browser.evaluate("document.querySelector('.sw-ocean').focus()");await key(' ','Space',true);await wait("motionPlayer.instance.animator.clip==='Jump'",10000);assert.ok(a.flight,'normal Space input launches before release');assert.equal(a.jump.height,1.2);await key(' ','Space',false);report.jump=await state();const clear=await browser.evaluate('motionPlayer.instance.rest.every(r=>r.bone===motionPlayer.instance.hip||r.bone.position.distanceTo(r.position)<1e-6)');assert.equal(clear,true);await browser.screenshot('land-jump');
 await wait('Boolean(motionPlayer.actor.terrainSupport&&!motionPlayer.actor.jumping)');await key('c','KeyC',true);await key('c','KeyC',false);await wait('!motionRenderer.perspective');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(report.errors,[]);report.passed=true;console.log('Normal-input mainland Walk/Run/Jump, landing and P45 return passed.');
}catch(error){report.failure=error.stack;report.last=await browser?.evaluate("window.motionPlayer?{actor:{id:motionPlayer.actor.id,moving:motionPlayer.actor.moving,running:motionPlayer.actor.running,terrainSupport:motionPlayer.actor.terrainSupport,point:motionPlayer.actor.worldPosition},clip:motionPlayer.instance.animator.clip,input:motionRenderer.walker.input,movable:motionRenderer.walker.movable()}:null").catch(()=>null);await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
