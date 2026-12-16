import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/pirates-camera-review'),directory=resolve(output,'saves-'+Date.now());
await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
const report={};let browser;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port,c=app.world.store.createCharacter('camera-review',{name:'Camera Mariner',sex:'male'});
 const p={x:219.5,y:364.5,z:1.205},support=app.world.world.land.support(p);assert(support);p.z=support.z;assert(app.world.world.land.clearance(p));
 app.world.store.change('camera-review',c.id,d=>{d.position=p;});
 for(let i=0;i<4;i++){
  const account='camera-peer:'+i,peer=app.world.store.createCharacter(account,{name:'Camera Peer '+String.fromCharCode(65+i)+'on',sex:'male'});
  app.world.store.change(account,peer.id,d=>{d.position=p;});app.world.world.join(account,peer.id);
 }
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account:'camera-review',scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{profileDirectory:resolve(output,'chromium')});
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:960,deviceScaleFactor:1,mobile:false});
 await browser.send('Network.enable');await browser.navigate(base+'/');
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));
 await browser.evaluate(`localStorage.setItem('pirates.world.camera','p45');window.qaPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h);true`);
 await browser.wait(()=>browser.evaluate('Boolean(window.qa?.renderer.landClient.world)'));
 await pause(1500);
 report.p45=await browser.evaluate('({width:qa.renderer.width,height:qa.renderer.height,unit:qa.renderer.unit,zoom:qa.renderer.camera.zoom,position:qa.state.self.position,actors:qa.state.crew.length})');
 await browser.screenshot('01-p45-3d');
 await browser.evaluate('window.heldView=qa.renderer.perspective;true');
 await browser.evaluate(`import('/pirates/modules/fishing/src/perspective-renderer.mjs').then(({PerspectiveRenderer})=>{const render=PerspectiveRenderer.prototype.render;PerspectiveRenderer.prototype.render=function(...args){try{return render.apply(this,args);}catch(error){window.qaFailureCounts={message:error.message,ships:args[0].ships.length,inactive:args[0].ships.filter(s=>s.phase==='inactive').length,counts:[...(this.renderBatches??this.batches).values()].reduce((n,b)=>(n[b.kind]=(n[b.kind]??0)+b.mesh.count,n),{})};throw error;}};});true`);
 const key=async k=>{await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:k,code:'Key'+k.toUpperCase(),windowsVirtualKeyCode:k.toUpperCase().charCodeAt(0)});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:k,code:'Key'+k.toUpperCase(),windowsVirtualKeyCode:k.toUpperCase().charCodeAt(0)});};
 await browser.evaluate('qa.renderer.canvas.focus();true');await key('c');await pause(6000);
 report.third=await browser.evaluate('({mode:qa.renderer.cameraController.mode,active:qa.renderer.perspectiveActive,failed:window.qaFailureCounts??null,log:document.querySelector(".world-log").innerText,stats:qa.renderer.perspective?.stats()})');
 await browser.screenshot('02-third');assert.equal(report.third.active,true,'C enters third person without primitive-budget fallback');
 const {zoom}=report.p45,oldClosest=(1/.6)*2;
 report.areaRatio=(oldClosest/zoom)**2;assert(Math.abs(report.areaRatio-1)<.00001,'P45 starts at the former closest zoom');
 report.canvasLayouts=[];
 for(const [quality,adaptive,dpr,width,height] of [['high',false,1,1920,960],['low',false,1,1920,960],['low',true,1,1920,960],['balanced',false,1.25,1280,800],['high',false,2,1024,768]]){
  await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:false});
  await browser.evaluate(`(()=>{const r=qa.renderer;r.configurePresentation({quality:${JSON.stringify(quality)},adaptive:${adaptive}});${adaptive?'for(let i=0;i<250;i++)r.presentation.observe(50,.06);':''}return true;})()`);
  await pause(500);
  const layout=await browser.evaluate(`(()=>{const r=qa.renderer,rect=node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};return {base:rect(r.canvas),third:rect(r.perspective.canvas),buffer:{width:r.perspective.canvas.width,height:r.perspective.canvas.height},ratio:r.perspective.ratio,aspect:r.perspective.camera.aspect};})()`);
  report.canvasLayouts.push({quality,adaptive,dpr,width,height,...layout});
  await browser.screenshot('layout-'+quality+'-'+(adaptive?'adaptive-':'')+dpr);
  for(const key of ['x','y','width','height'])assert(Math.abs(layout.base[key]-layout.third[key])<1,'third-person '+key+' fills viewport at '+quality+' / '+dpr+' DPR');
  assert(Math.abs(layout.aspect-layout.base.width/layout.base.height)<.001,'camera aspect matches its display');
 }
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:960,deviceScaleFactor:1,mobile:false});
 await browser.evaluate("qa.renderer.configurePresentation({quality:'high',adaptive:false});true");await pause(500);
 for(let i=0;i<2;i++){
  await browser.evaluate('qa.renderer.canvas.focus();true');await key('c');await browser.wait(()=>browser.evaluate("qa.renderer.cameraController.mode==='aligned'&&!qa.renderer.cameraController.transition&&qa.renderer.perspective===heldView"));await pause(400);
  assert.equal(await browser.evaluate('qa.renderer.cameraController.mode'),'aligned');
  await key('c');await browser.wait(()=>browser.evaluate('qa.renderer.perspectiveActive'));await pause(1200);
  assert.equal(await browser.evaluate('qa.renderer.cameraController.mode'),'third');
 }
 report.repeatedSwitches=true;
 await browser.evaluate('qa.renderer.canvas.focus();true');await key('c');await browser.wait(()=>browser.evaluate("qa.renderer.cameraController.mode==='aligned'&&!qa.renderer.cameraController.transition&&qa.renderer.perspective===heldView"));
 report.sharedSceneRetained=true;report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);
 report.resources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>({url:e.params.response.url,status:e.params.response.status}));
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.resources,[]);report.passed=true;
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.message);}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
console.log(JSON.stringify(report));
