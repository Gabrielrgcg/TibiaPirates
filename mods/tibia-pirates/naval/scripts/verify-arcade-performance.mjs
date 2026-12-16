import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {repairSites} from '../src/repair-targets.mjs';
import {interactionTarget} from '../src/interaction.mjs';
import {shipObjects} from '../src/simulation.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve('build/arcade-performance');await mkdir(folder,{recursive:true});const reports=[];
const hudOnly=process.argv.includes('--hud-only');
const scenarios=hudOnly||process.argv.includes('--normal-only')?[[3,false]]:process.argv.includes('--fallback-only')?[[5,true]]:[[3,false],[5,true]];
for(const [index,blockWorker]of scenarios){
  const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store}),address=await app.listen(0),browser=await reviewBrowser(folder);
  const click=s=>browser.evaluate(`document.querySelector(${JSON.stringify(s)}).click()`),delay=ms=>new Promise(r=>setTimeout(r,ms));
  let phase='navigate';const mark=value=>{phase=value;console.log('Act',index+1,value);};
  try{
    mark('navigate');
    await browser.send('Network.enable');await browser.navigate(`http://127.0.0.1:${address.port}/`);
    await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('#board'))"));
    mark('instrument');await browser.evaluate(`(async()=>{
      const perf=window.__arcadePerf={frames:[],maxBatch:0,lastSuccess:0};const NativeWorker=window.Worker;
      if(${blockWorker})window.Worker=class extends NativeWorker{constructor(url,options){if(String(url).endsWith('/surface-worker.mjs'))throw Error('Test: graphics worker unavailable');super(url,options);}};
      const post=NativeWorker.prototype.postMessage;NativeWorker.prototype.postMessage=function(data,...rest){if(data?.jobs)perf.maxBatch=Math.max(perf.maxBatch,data.jobs.length);return post.call(this,data,...rest);};
      const {ShipWarsRenderer}=await import('/src/renderer.mjs'),frame=ShipWarsRenderer.prototype.frame;
      ShipWarsRenderer.prototype.frame=function(...args){window.__arcadeRenderer=this;const start=performance.now();try{const result=frame.apply(this,args);perf.lastSuccess=performance.now();perf.zoom=this.camera.zoom;perf.camera={x:this.camera.x,y:this.camera.y};return result;}finally{perf.frames.push(performance.now()-start);if(perf.frames.length>2400)perf.frames.shift();perf.worker=Boolean(this.painter.worker);perf.pending=this.painter.pending.size;perf.renders=this.painter.renders;perf.dpr=this.dpr;}};
    })()`);
    mark('board');await click('#board');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('[data-slot=\"1\"]'))"));await click('[data-slot="1"]');
    await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));await click('.cp-main-actions button:last-child');
    await browser.wait(()=>browser.evaluate("document.querySelectorAll('.atlas-node').length===6"));
    mark('route fixture');const w=app.match,player=()=>w.crew.find(a=>!a.bot);
    for(let i=0;i<index;i++)store.clearCampaign(w.identity,w.profile.id,i,'standard','performance-'+i);
    const profile=store.loadCampaign(w.identity,w.profile.id);
    assert.ok(w.campaignCommand(player().playerId,{action:'sail',act:index,difficulty:'standard',campaignId:profile.id,revision:profile.revision}).ok);
    await browser.wait(()=>browser.evaluate("!document.querySelector('.arcade-chart,.bc-panel')"));
    mark('quality open');await click('.sw-camera-controls button[aria-haspopup=dialog]');
    assert.equal(await browser.evaluate("document.querySelector('[name=quality]').value"),'balanced');assert.equal(await browser.evaluate("document.querySelector('[name=adaptive]').checked"),true);
    assert.equal(await browser.evaluate("document.querySelector('[name=cinematic]').checked"),false);
    mark('quality low');await browser.evaluate("const s=document.querySelector('[name=quality]');s.value='low';s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.naval-view-settings button[value=close]').click()");
    mark('quality backing');await browser.wait(()=>browser.evaluate("document.querySelector('.sw-ocean').width<=innerWidth*.75"));
    while(w.campaignPhase==='approach'){Object.assign(w.ships[0],w.waypoint);w.step(1/30);}
    mark('encounter');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.arcade-cinematic'))"));await click('.cinema-top button');
    await browser.wait(()=>browser.evaluate("document.querySelector('.bc-actions button')?.textContent.includes('ENGAGE')"));await click('.bc-actions button');
    await browser.wait(()=>browser.evaluate("!document.querySelector('.bc-panel,.arcade-cinematic,.arcade-chart')"));
    // A bot repair claim must not become an E target or stop the canvas schedules.
    mark('busy repair HUD');assert.ok(w.campaignCommand(player().playerId,{action:'pause'}).ok);
    const ship=w.ships[0],part=componentByRole(ship,'port-0','cannon'),helper=w.crew.find(a=>a.team===player().team&&a.bot&&a.role==='engineer');
    ship.hp=ship.maxHp;ship.deckHoles=[];ship.deckRevision++;
    for(const c of ship.components){c.hp=c.maxHp;c.destroyed=false;}
    part.hp=0;part.destroyed=true;ship.damageRevision++;
    const site=repairSites(ship).find(s=>s.componentId===part.id),originalLocal={...player().local};
    w.releaseActor(player());Object.assign(player(),{local:{x:site.x,y:site.y+.65},z:site.z,dead:false});
    helper.repair={targetId:site.id,progress:0};
    const selected=interactionTarget(player(),ship,w,shipObjects(ship));
    assert.notEqual(selected?.id,site.id,JSON.stringify({selected,site}));
    assert.equal(interactionTarget(player(),ship,w,shipObjects(ship),site.id),null);
    await delay(250);assert.equal(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').length,0);
    // Only the capture hides the pause curtain; the authoritative fixture stays paused.
    await browser.evaluate("document.querySelector('.arcade-pause').style.visibility='hidden'");
    try{await browser.screenshot(`act-${index+1}-busy-repair`);}finally{await browser.evaluate("document.querySelector('.arcade-pause').style.visibility=''");}
    helper.repair=null;part.hp=part.maxHp;part.destroyed=false;ship.damageRevision++;player().local=originalLocal;
    assert.ok(w.campaignCommand(player().playerId,{action:'resume'}).ok);
    await browser.wait(()=>browser.evaluate("!document.querySelector('.arcade-pause')"));
    if(hudOnly){
      await delay(1000);assert.equal(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').length,0);
      const injectedAt=await browser.evaluate("(()=>{const r=window.__arcadeRenderer,draw=r.drawFrame;r.drawFrame=function(...args){this.drawFrame=draw;throw Error('Verifier: transient display error');};return performance.now();})()");
      await browser.wait(()=>browser.evaluate(`window.__arcadePerf.lastSuccess>${injectedAt+200}`));
      const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.equal(errors.length,1);assert.match(errors[0].params.exceptionDetails.exception.description,/Verifier: transient display error/);
      const pan=await browser.evaluate('({...window.__arcadeRenderer.pan})');
      await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:800,y:500,button:'right',buttons:2,clickCount:1});
      await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:900,y:550,button:'right',buttons:2});
      await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:900,y:550,button:'right',buttons:0,clickCount:1});
      const moved=await browser.evaluate('({...window.__arcadeRenderer.pan})');assert.ok(Math.hypot(moved.x-pan.x,moved.y-pan.y)>.1,'right-drag still pans after a display error');
      console.log('Busy repair HUD: PASS, no unexpected canvas exceptions; injected error remains observable and drawing resumes');continue;
    }
    // Hold both fleets alive to measure the full creature scene rather than a victory menu.
    for(const s of w.ships){s.hp=s.maxHp=20000;for(const c of s.components)c.hp=c.maxHp=20000;}
    for(const a of w.crew)a.hp=a.maxHp=20000;
    const tickTimes=[],step=w.step.bind(w);w.step=dt=>{const start=performance.now();try{return step(dt);}finally{const ms=performance.now()-start;tickTimes.push(ms);if(ms>100)console.log('Slow tick',JSON.stringify({ms,time:w.time,holes:w.ships.map(s=>s.deckHoles.length),crew:w.crew.map(a=>({role:a.role,repair:a.repair?.targetId,destination:a.destination}))}));}};
    mark('summons');w.natureCall.random=()=>.95;assert.ok(w.natureCall.cast(player()));
    w.natureCall.random=()=>.7;for(const a of w.crew.filter(a=>a.team==='coral'))assert.ok(w.natureCall.cast(a));
    mark('sample 60 seconds');await browser.evaluate('window.__arcadePerf.frames=[]');
    const realStarted=performance.now(),simulationStarted=w.time,clockSamples=[];
    for(let n=0;n<6;n++){
      await delay(10000);
      clockSamples.push({realSeconds:(performance.now()-realStarted)/1000,simulationSeconds:w.time-simulationStarted});
      const heartbeat=await browser.evaluate('({age:performance.now()-window.__arcadePerf.lastSuccess,frames:window.__arcadePerf.frames.length})');
      assert.ok(heartbeat.age<3000,`main canvas stopped: ${JSON.stringify(heartbeat)}`);
      const before=await browser.evaluate('({zoom:window.__arcadePerf.zoom,camera:window.__arcadePerf.camera})');
      await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:800,y:500,deltaX:0,deltaY:n%2?120:-120});
      await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:800,y:500,button:'right',buttons:2,clickCount:1});
      await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:900,y:550,button:'right',buttons:2});
      await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:900,y:550,button:'right',buttons:0,clickCount:1});
      await delay(500);
      const after=await browser.evaluate('({zoom:window.__arcadePerf.zoom,camera:window.__arcadePerf.camera})');
      assert.ok(Math.abs(after.zoom-before.zoom)>.001,'zoom still redraws during combat');
      console.log('Act',index+1,'canvas heartbeat',n+1,JSON.stringify(heartbeat));
    }
    const result=await browser.evaluate('window.__arcadePerf');result.frames.sort((a,b)=>a-b);
    const at=p=>Number((result.frames[Math.min(result.frames.length-1,Math.floor(result.frames.length*p))]??0).toFixed(2));
    const inputs=new Map();for(const e of browser.events){if(e.method==='Network.requestWillBeSent'&&new URL(e.params.request.url).pathname==='/api/input')inputs.set(e.params.requestId,{at:e.params.timestamp});if(e.method==='Network.loadingFinished'&&inputs.has(e.params.requestId))inputs.get(e.params.requestId).ms=(e.params.timestamp-inputs.get(e.params.requestId).at)*1000;if(e.method==='Network.loadingFailed'&&inputs.has(e.params.requestId))inputs.get(e.params.requestId).error=e.params.errorText;}
    const completed=[...inputs.values()].filter(i=>i.ms!==undefined),errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');
    const realSeconds=(performance.now()-realStarted)/1000,simulationSeconds=w.time-simulationStarted;
    tickTimes.sort((a,b)=>a-b);
    const report={act:index+1,forcedWorkerFailure:blockWorker,realSeconds,simulationSeconds,clockRatio:simulationSeconds/realSeconds,clockSamples,tickMs:{p50:tickTimes[Math.floor(tickTimes.length*.5)],p99:tickTimes[Math.floor(tickTimes.length*.99)],max:tickTimes.at(-1)},frames:result.frames.length,frameMs:{p50:at(.5),p95:at(.95),max:at(1)},graphicsWorker:result.worker,pending:result.pending,renders:result.renders,pixelRatio:result.dpr,maxWorkerBatch:result.maxBatch,inputResponses:completed.length,maxInputMs:Math.round(Math.max(0,...completed.map(i=>i.ms))),failedInputs:[...inputs.values()].filter(i=>i.error),runtimeErrors:errors.length,errorDetails:errors.map(e=>e.params.exceptionDetails.exception?.description??e.params.exceptionDetails.text)};
    reports.push(report);await writeFile(resolve(folder,'report.json'),JSON.stringify(reports,null,2)+'\n');console.log(JSON.stringify(report));
    assert.equal(report.runtimeErrors,0);assert.equal(report.failedInputs.length,0);assert.ok(report.frames>30);assert.ok(report.frameMs.max<10000);assert.ok(report.maxInputMs<10000);assert.ok(report.inputResponses>30);assert.ok(report.maxWorkerBatch<=8);assert.equal(report.graphicsWorker,!blockWorker);
    assert.ok(report.clockRatio>=.95&&report.clockRatio<=1.05,`simulation slowed against real time: ${report.clockRatio}`);
    await browser.screenshot(`act-${index+1}-${blockWorker?'worker-fallback':'worker'}`);
  }catch(error){console.error('Failed phase:',phase);console.error('HUD:',await browser.evaluate("document.querySelector('[data-object-detail]')?.textContent").catch(()=>null));if(phase==='board')console.error('Boarding screen:',await browser.evaluate('document.body.innerText.slice(0,1200)').catch(()=>null));console.error('Runtime errors:',JSON.stringify(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.exception?.description??e.params.exceptionDetails.text)));throw error;}finally{await browser.close();await app.close();store.close();}
}
