import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {createMainlandPreview} from '../../fishing/scripts/preview-mainland.mjs';
import {loadMainland} from '../mainland.mjs';
import {surfaceHeight} from '../src/land-world.mjs';
import {reviewBrowser} from './review-browser.mjs';

// Setup positions belong only to these isolated fixtures. Movement uses real keyboard events.
const output=resolve(process.argv[2]??'build/citizen-review/browser');await mkdir(output,{recursive:true});
const city=JSON.parse(await readFile('assets/map/mainland/waypoints.json')).find(c=>c.id==='thais'),report={modes:[]};
const modes=process.argv.length>3?process.argv.slice(3):['naval','fishing'];
if(modes.some(mode=>!['naval','fishing'].includes(mode)))throw Error('Expected naval or fishing.');
for(const mode of modes){
 const folder=resolve(output,mode);await mkdir(folder,{recursive:true});
 const app=mode==='naval'?await createPiratesDev({directory:resolve(folder,'private-dev'),mainland:loadMainland({enabled:true}),forcePrototype:false}):createMainlandPreview();
 const result={mode,movement:[]};let browser,deadline;
 try{
  const address=await app.listen(0,'127.0.0.1'),base='http://127.0.0.1:'+address.port;browser=await reviewBrowser(folder,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});deadline=setTimeout(()=>void browser.close(),8*60000);
  const wait=async(expression,timeout=45000)=>{const until=Date.now()+timeout;while(Date.now()<until){if(await browser.evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+expression);};
  const waitServer=async(predicate,label)=>{const until=Date.now()+12000;while(Date.now()<until){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw Error('Server timed out: '+label);};
  const click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled)`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
  const key=(key,code,down,modifiers=0)=>browser.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key,code,modifiers,windowsVirtualKeyCode:code==='ShiftLeft'?16:key.toUpperCase().charCodeAt(0)});
  await browser.send('Emulation.setDeviceMetricsOverride',{width:960,height:720,deviceScaleFactor:1,mobile:false});
  console.log(mode+': loading isolated game');await browser.navigate(base+'/');let world;
  if(mode==='naval'){
   await wait('Boolean(document.querySelector(".outfit-wardrobe"))');
   await browser.evaluate(`(async()=>{const {MarineRenderer}=await import('/pirates/modules/naval/src/marine-renderer.mjs'),prepare=MarineRenderer.prototype.prepareMap;MarineRenderer.prototype.prepareMap=async function(...args){window.citizenRenderer=this;return prepare.apply(this,args);};})()`);
   await browser.evaluate("[...document.querySelectorAll('.pirates-mode')].find(e=>e.querySelector('h2')?.textContent==='Naval PvP').querySelector('.pirates-train').click()");await click('[data-hero=corsair]');await click('[data-confirm-hero]');
   await wait('Boolean(window.citizenRenderer?.state?.publicMatch&&!document.querySelector(".voyage-loading"))');world=[...app.gateway.active.values()].find(e=>e.training).match;
  }else{
   await wait('window.game?.state?.phase==="harbor"');await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=corsair]');await click('[data-confirm-hero]');await click('[data-action=start]');await wait('game.state.phase==="live"');await browser.evaluate('void(window.citizenRenderer=game.renderer)');world=[...app.rooms.values()][0].match;
  }
  console.log(mode+': controls mounted');const actor=world.crew.find(a=>!a.bot);assert.ok(actor);world.bots=false;
  const candidates=world.land.geometry.query(city.view.x-35,city.view.y-35,city.view.x+35,city.view.y+35).surfaces.filter(s=>s.r[9]===7).map(s=>({x:s.r[0]+.5,y:s.r[1]+.5,z:surfaceHeight(s.r,s.r[0]+.5,s.r[1]+.5)}));
  const point=candidates.find(p=>world.land.clearance(p)&&[[1,0],[-1,0],[0,1],[0,-1]].every(([x,y])=>{const r=world.land.move(p,{x,y},1,6);return r.support&&Math.hypot(r.point.x-p.x,r.point.y-p.y)>5.99;}));assert.ok(point,'open flat street fixture');result.origin=point;result.landRevision=world.land.revision;
  const place=looktype=>{world.releaseActor(actor);actor.flight=actor.water=actor.supportLocal=null;actor.supportShipId=null;const support=world.land.support(point);actor.terrainSupport=support.id;actor.groundSurface={id:support.id,floor:7};actor.character={name:'Citizen review',outfit:{looktype,head:78,body:68,legs:58,feet:38,addons:3}};world.heroRuntime.sync(actor,point);};
  place(128);await browser.evaluate("citizenRenderer.setCameraMode('p45');citizenRenderer.followPlayer();citizenRenderer.cameraReady=false");
  await wait('citizenRenderer.state.crew.find(a=>a.id===citizenRenderer.selected)?.terrainSupport&&citizenRenderer.landClient.stats.ready&&citizenRenderer.landClient.stats.pending===0');
  await browser.evaluate(`window.citizenSamples=[];window.citizenHashes=new Map();const sprites=citizenRenderer.outfitPainter.sprites,draw=sprites.draw.bind(sprites);sprites.draw=function(ctx,a,...args){const rendered=draw(ctx,a,...args);if(rendered&&a.id===citizenRenderer.selected){const f=this.latest.get(a.id),fields=f.key.split(':');let hash=citizenHashes.get(f.key);if(hash===undefined){const px=f.image.getContext('2d').getImageData(0,0,f.image.width,f.image.height).data;hash=2166136261;for(const v of px)hash=Math.imul(hash^v,16777619)>>>0;citizenHashes.set(f.key,hash);}citizenSamples.push({key:f.key,dir:Number(fields.at(-2)),phase:Number(fields.at(-1)),hash,moving:a.moving,running:a.running,facing:a.facing,speed:a.moveSpeed,point:a.worldPosition});if(citizenSamples.length>120)citizenSamples.shift();}return rendered;};citizenRenderer.canvas.focus();`);
  await browser.evaluate("Promise.all([128,136].map(id=>citizenRenderer.outfitPainter.sprites.sprites.preloadOutfit(id)))");console.log(mode+': floor collision and native frames loaded');
  await browser.evaluate(`window.citizenVideoParts=[];window.citizenVideo=new MediaRecorder(citizenRenderer.canvas.captureStream(6),{mimeType:'video/webm;codecs=vp8'});citizenVideo.ondataavailable=e=>{if(e.data.size)citizenVideoParts.push(e.data);};citizenVideo.start(200);`);
  for(const looktype of [128,136])for(const [input,code,dir]of [['w','KeyW',0],['d','KeyD',1],['s','KeyS',2],['a','KeyA',3]]){
   place(looktype);await wait(`(()=>{const a=citizenRenderer.state.crew.find(a=>a.id===citizenRenderer.selected);return a?.character?.outfit.looktype===${looktype}&&Math.hypot(a.worldPosition.x-${point.x},a.worldPosition.y-${point.y})<.05;})()`);
   await browser.evaluate("citizenSamples=[];citizenRenderer.canvas.focus()");await key(input,code,true);
   await wait(`new Set(citizenSamples.filter(s=>s.key.startsWith('${looktype}:')&&s.moving&&s.dir===${dir}&&s.phase>0).map(s=>s.phase)).size===2`,12000);
   const samples=await browser.evaluate(`citizenSamples.filter(s=>s.key.startsWith('${looktype}:')&&s.moving&&s.dir===${dir}&&s.phase>0)`);assert.ok(new Set(samples.map(s=>s.hash)).size>=2);await waitServer(()=>actor.moving&&Math.hypot(actor.worldPosition.x-point.x,actor.worldPosition.y-point.y)>.05,'authoritative displacement');assert.ok(Math.abs(actor.worldPosition.z-point.z)<1e-5);assert.equal(actor.water,null);
   await key(input,code,false);await wait('citizenSamples.at(-1)?.phase===0&&!citizenSamples.at(-1)?.moving');await waitServer(()=>!actor.moving,'released movement');
   await browser.screenshot(looktype+'-direction-'+dir);result.movement.push({looktype,dir,phases:[...new Set(samples.map(s=>s.phase))],hashes:[...new Set(samples.map(s=>s.hash))],end:{...actor.worldPosition}});
   console.log(mode+' Citizen '+looktype+' direction '+dir+': moving pixels and grounded feet passed');
  }
  place(128);await wait('citizenRenderer.state.crew.find(a=>a.id===citizenRenderer.selected)?.character?.outfit.looktype===128');await browser.evaluate('citizenSamples=[]');await key('Shift','ShiftLeft',true,8);await key('w','KeyW',true,8);
  await wait('citizenSamples.some(s=>s.moving&&s.running&&s.phase>0)');result.run=await browser.evaluate('citizenSamples.findLast(s=>s.moving&&s.running&&s.phase>0)');await waitServer(()=>actor.running,'run input acknowledgement');await key('w','KeyW',false,8);await key('Shift','ShiftLeft',false);await wait('citizenSamples.at(-1)?.phase===0&&!citizenSamples.at(-1)?.moving');await waitServer(()=>!actor.moving,'released run');console.log(mode+': native Walk/Run checks passed');
  const video=await browser.evaluate("new Promise(resolve=>{citizenVideo.onstop=()=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob(citizenVideoParts,{type:'video/webm'}));};citizenVideo.stop();})");await writeFile(resolve(folder,'citizen-walk-run.webm'),Buffer.from(video.split(',')[1],'base64'));
  await browser.evaluate("citizenRenderer.setCameraMode('third')");await wait('citizenRenderer.perspectiveActive&&citizenRenderer.outfitPainter.entries.get(citizenRenderer.selected)?.instance.heroId==="outfit:128"');
  const instance=()=>browser.evaluate('({renders:citizenRenderer.outfitPainter.renders,clip:citizenRenderer.outfitPainter.entries.get(citizenRenderer.selected).instance.animator.clip})');const before=await instance();await key('w','KeyW',true);await wait('citizenRenderer.outfitPainter.entries.get(citizenRenderer.selected).instance.animator.clip==="Walk"');result.perspective=await instance();assert.ok(result.perspective.renders>before.renders);await key('w','KeyW',false);
  await browser.screenshot('citizen-perspective');await browser.evaluate("citizenRenderer.setCameraMode('p45')");await wait('!citizenRenderer.perspective');
  result.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error'&&e.params.args.some(a=>/shader|GL_INVALID|WebGLProgram/i.test(a.value??a.description??'')));assert.deepEqual(result.errors,[]);result.passed=true;
 }catch(error){result.failure=error.stack;result.body=await browser?.evaluate('document.body.innerText').catch(()=>null);result.last=await browser?.evaluate('({samples:window.citizenSamples,input:window.citizenRenderer?.walker.input,spriteError:window.citizenRenderer?.outfitPainter.sprites.error?.message})').catch(()=>null);await browser?.screenshot('failure').catch(()=>{});throw error;}
 finally{clearTimeout(deadline);await browser?.close();await app.close();report.modes.push(result);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
}
console.log('PASS: '+modes.join(' and ')+' native Citizen facings, Walk/Run pixels, flat support and perspective smoke.');
