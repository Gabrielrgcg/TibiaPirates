import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
if(!process.env.NAVAL_BROWSER){console.log('SKIP: Set NAVAL_BROWSER to an installed Chromium executable for native camera QA.');process.exit(0);}
const output=resolve(process.argv[2]??'build/camera-switch-review/native'),directory=resolve(output,'saves-'+Date.now());await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true}),report={};let browser,deadline,progress;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port,account='camera-radius',c=app.world.store.createCharacter(account,{name:'Camera Explorer',sex:'male'}),p={x:219.5,y:364.5,z:1.205};assert(app.world.world.land.clearance(p));app.world.store.change(account,c.id,d=>{d.position=p;});const secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});deadline=setTimeout(()=>void browser.close(),8*60000);progress=setInterval(()=>console.log(report.phase??'opening'),15000);await browser.send('Network.enable');await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.navigate(base+'/');const wait=async e=>{for(let i=0;i<300;i++){if(await browser.evaluate(e))return;const mountError=await browser.evaluate('window.qaMountError');if(mountError)throw Error(mountError);if(await browser.evaluate('Boolean(window.qa?.renderer.cameraFailed)'))throw Error(await browser.evaluate('document.querySelector(".world-log").innerText'));await pause(200);}throw Error('Timed out waiting for '+e);};await wait("Boolean(document.querySelector('.world-login'))");

 await browser.evaluate(`localStorage.setItem('pirates.world.camera','p45');window.qaPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(error=>window.qaMountError=error.stack);true`);await wait('Boolean(window.qa?.renderer.landClient.world)');assert.equal(await browser.evaluate('qa.renderer.cameraController.mode'),'aligned');
 const key=async(key,type='keyDown')=>browser.send('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)}),tap=async k=>{await key(k);await key(k,'keyUp');};
 const switchTo=async mode=>{
  await tap('c');
  await wait('qa.renderer.cameraController.mode==='+JSON.stringify(mode)+'&&!qa.renderer.cameraController.transition&&qa.renderer.perspectiveActive');
 };
 await switchTo('third');
 if(process.env.WORLD_ACTOR_TRANSITION==='1'){report.phase='actor capture transition';const {verifyActorTransition}=await import('./actor-transition-probes.mjs');report.actorTransition=await verifyActorTransition({browser,wait,pause});}
 if(process.env.WORLD_MODEL_IDENTITY==='1'){report.phase='model identity GPU and screenshot area';const {verifyModelIdentity}=await import('./model-identity-probes.mjs');report.modelIdentity=await verifyModelIdentity({browser,app,character:c,wait,pause});}
 await browser.evaluate(`(()=>{window.videoParts=[];const r=qa.renderer;window.videoCanvas=document.createElement('canvas');videoCanvas.width=1024;videoCanvas.height=700;window.videoTimer=setInterval(()=>{const ctx=videoCanvas.getContext('2d');ctx.globalAlpha=1;ctx.drawImage(r.canvas,0,0,1024,700);if(r.perspective){ctx.globalAlpha=r.cameraPose.opacity;ctx.drawImage(r.perspective.canvas,0,0,1024,700);}},80);window.videoStream=videoCanvas.captureStream(12);window.video=new MediaRecorder(videoStream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:700000});video.ondataavailable=e=>{if(e.data.size)videoParts.push(e.data);};video.start(200);window.heldView=r.perspective;window.contexts=0;const create=r.perspectiveLifecycle.create;r.perspectiveLifecycle.create=async(...a)=>{contexts++;return create(...a);};})();true`);
 report.phase='continuous model-camera switches';
 report.switches=[];
 for(const mode of ['aligned','third','aligned','third','aligned']){
  const start=await browser.evaluate('performance.now()');await switchTo(mode);
  const sample=await browser.evaluate('({mode:qa.renderer.cameraController.mode,ms:performance.now()-'+start+',sameContext:qa.renderer.perspective===heldView,opacity:qa.renderer.cameraPose.opacity})');
  assert(sample.sameContext);assert.equal(sample.opacity,1);assert(sample.ms<2000);report.switches.push(sample);
 }
 await browser.screenshot('p45-3d');
 const video=await browser.evaluate(`new Promise(ok=>{video.onstop=()=>{clearInterval(videoTimer);videoStream.getTracks().forEach(t=>t.stop());const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.readAsDataURL(new Blob(videoParts,{type:'video/webm'}));};video.stop();})`);const recording=Buffer.from(video,'base64');report.recordingBytes=recording.length;assert(recording.length>1024,'camera recording must contain encoded frames');await writeFile(resolve(output,'smooth-switch.webm'),recording);
 report.phase='chart standby';
 await tap('m');await wait('qa.renderer.overview');const chartFrame=await browser.evaluate('heldView.renderer.info.render.frame');
 await pause(300);assert.equal(await browser.evaluate('heldView.renderer.info.render.frame'),chartFrame);
 await tap('m');await wait('!qa.renderer.overview&&qa.renderer.perspectiveActive');
 report.phase='streaming during P45 3D travel';
 const world=app.world.world,actor=world.crew.find(a=>a.id===c.id),destination=[55,65,-55,-65].flatMap(dx=>[0,-10,10,-20,20].map(dy=>({x:p.x+dx,y:p.y+dy,z:p.z}))).find(p=>world.land.clearance(p));assert(destination,'background travel needs a nearby safe fixture');
 const travelDraws=await browser.evaluate('heldView.renderer.info.render.frame');world.place(actor,destination);
 await wait('Math.abs(qa.renderer.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-'+destination.x+')<.2');
 await wait('Math.hypot(heldView.eye.x-'+destination.x+',heldView.eye.z+'+destination.y+')<.5&&heldView.coast.world.readyNear(heldView.eye)');
 report.travel=await browser.evaluate('({sameContext:qa.renderer.perspective===heldView,draws:heldView.renderer.info.render.frame})');assert(report.travel.sameContext);assert(report.travel.draws>travelDraws);
 await switchTo('third');assert.equal(await browser.evaluate('contexts'),0);await browser.screenshot('third-after-travel');
 report.phase='world exit cleanup';await browser.evaluate('qa.dispose();true');await wait('heldView.disposed');report.release=await browser.evaluate('({bytes:heldView.coast.world.bytes,scenery:heldView.coast.world.scenery.stats,lost:heldView.renderer.getContext().isContextLost()})');assert.equal(report.release.bytes,0);assert.equal(report.release.scenery.bytes,0);assert.equal(report.release.scenery.batchBytes,0);assert.equal(report.release.scenery.textureBytes,0);assert(report.release.lost);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params);report.failedResources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>e.params.response.url);assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResources,[]);report.passed=true;

}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);}
finally{clearTimeout(deadline);clearInterval(progress);await browser?.close();await app.close();await writeFile(resolve(output,'profile-report.json'),JSON.stringify(report,null,2));}
