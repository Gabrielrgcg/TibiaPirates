import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/sewer-floor-review/browser'),assets=resolve(process.argv[3]??'assets/map/mainland');await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now()),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true,directory:assets}),worldAtlasDirectory:assets,worldEnabled:true}),report={crossings:[]};let browser,progress,deadline;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port,account='sewer-floor-review',c=app.world.store.createCharacter(account,{name:'Sewer Mariner',sex:'male'}),z=landFloorHeight(8),start={x:226.1,y:362.5,z};
 app.world.store.change(account,c.id,d=>{d.position=start;});
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 const world=app.world.world,a=world.crew.find(a=>a.id===c.id),step=world.crewStep.bind(world);report.lowest=z;report.supportLosses=0;
 world.crewStep=(actor,...args)=>{step(actor,...args);if(actor===a){report.lowest=Math.min(report.lowest,world.point(a).z);if(actor.flight||actor.water||!actor.terrainSupport)report.supportLosses++;}};
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576','--media-cache-size=1']});deadline=setTimeout(()=>void browser.close(),4*60000);progress=setInterval(()=>console.log('Sewer QA: '+(report.phase??'opening')),15000);await browser.send('Network.enable');await browser.navigate(base+'/');
 const wait=async expression=>{for(let i=0;i<450;i++){if(await browser.evaluate(expression))return;const failure=await browser.evaluate('window.qaError??(window.qa?.renderer.cameraFailed?document.querySelector(".world-log").innerText:null)');if(failure)throw Error(failure);await pause(200);}throw Error('Timed out: '+expression);};await wait("Boolean(document.querySelector('.world-login'))");
 report.phase='loading sewer';await browser.evaluate(`window.qaPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.qaError=e.stack);true`);await wait('Boolean(window.qa)&&qa.input.active');
 const key=(key,type)=>browser.send('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase()});
 for(const camera of ['aligned','third']){
  if(await browser.evaluate('qa.renderer.cameraController.mode')!==camera){await browser.evaluate('document.querySelector("[data-view]").click();true');await wait(`qa.renderer.cameraController.mode===${JSON.stringify(camera)}&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition&&qa.input.active`);}
  for(const bridge of [false,true,false]){
   report.phase=camera+' / bridge '+bridge;
   if(world.mechanisms.state.bridge!==bridge){
    const lever=world.content.objects.find(o=>o.id==='bridge-east').point;
    world.place(a,{...lever,x:lever.x-1});
    await wait('qa.input.active && !document.querySelector(".world-use").hidden && document.querySelector(".world-use").textContent.includes("Drawbridge lever")');
    await key('f','keyDown');await key('f','keyUp');
    await wait(`qa.state.mechanisms.bridge===${bridge}`);
    assert.equal(world.mechanisms.state.bridge,bridge);
   }
   for(const x of [224.5,225.5]){
    const p={x,y:362.5,z,floor:8};
    assert.equal(Boolean(world.land.support(p)),bridge);
    assert.equal(await browser.evaluate(`Boolean(qa.renderer.landClient.world.support(${JSON.stringify(p)}))`),bridge);
   }
   world.place(a,start);
   await wait('Math.abs(qa.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-226.1)<.05');await pause(250);
   const forward=camera==='third'?'w':'d';await key(forward,'keyDown');await pause(450);await key(forward,'keyUp');await pause(300);
   const point=world.point(a),client=await browser.evaluate(`(()=>{const r=qa.renderer,p=r.walker.sample(performance.now());return {support:r.landClient.world.support({x:227.5,y:362.5,z:${z}}),position:p.worldPosition,flight:!!p.flight,water:!!p.water,mode:r.cameraController.mode};})()`);
   report.lastAttempt={camera,bridge,point,client};assert(point.x>226.4&&point.x<228);assert(Math.abs(point.z-z)<1e-6);assert(a.terrainSupport&&!a.flight&&!a.water);assert(client.support&&!client.flight&&!client.water);assert(Math.abs(client.position.z-z)<1e-6);report.crossings.push({camera,bridge,position:point,predicted:client.position,support:client.support.id});
  }
  await browser.screenshot('sewer-'+camera);
 }
 assert.equal(report.supportLosses,0);assert.equal(report.lowest,z);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params);report.failedResources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>e.params.response.url);assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResources,[]);report.passed=true;await browser.evaluate('qa.dispose();true');
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);await browser?.screenshot('failure').catch(()=>{});}
finally{clearInterval(progress);clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
