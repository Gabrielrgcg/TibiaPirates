import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {reviewBrowser} from './review-browser.mjs';
import {walkable} from '../src/navigation.mjs';
import {shipObjects} from '../src/naval-core.mjs';

const folder=resolve(process.argv[2]??'build/pirates-network/browser');await mkdir(folder,{recursive:true});
const report=[],browser=await reviewBrowser(folder,{profileDirectory:process.env.NETWORK_BROWSER_PROFILE,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']}),delay=ms=>new Promise(r=>setTimeout(r,ms));
const camera=process.env.NETWORK_CAMERA??'third';assert.ok(['third','p45'].includes(camera));
const percentile=(values,p)=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]??null;};
async function wait(expression){
  const end=Date.now()+45000;while(Date.now()<end){if(await browser.evaluate(expression))return;await delay(100);}
  await browser.screenshot('failure').catch(()=>{});
  const diagnostic={expression,body:await browser.evaluate('document.body.innerText.slice(0,3000)'),errors:browser.events.filter(e=>e.method==='Runtime.exceptionThrown')};
  await writeFile(resolve(folder,'failure.json'),JSON.stringify(diagnostic,null,2));throw Error('Browser wait: '+expression);
}
const key=(type,key='d')=>browser.send('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});
const click=async selector=>{
  const point=await browser.evaluate(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});element.scrollIntoView({block:'center'});const r=element.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
};

try{for(const mode of (process.env.NETWORK_MODES??'naval,arcade,fishing').split(',')){
  const roomCheck=mode==='fishing'&&process.env.NETWORK_ROOM_CHECK==='1';
  const store=mode==='arcade'?new BountyStore():null;
  const app=mode==='fishing'?createFishingServer():mode==='arcade'?createBountyCampaignServer({enabled:true,store}):createShipWarsServer({matchOptions:{bots:false}});
  const net={rtt:0,bytes:0,silent:false,streams:0},original=app.server.listeners('request')[0],pending=new Set();
  const later=(fn,ms)=>{const timer=setTimeout(()=>{pending.delete(timer);fn();},ms);pending.add(timer);};
  app.server.removeAllListeners('request');
  app.server.on('request',(req,res)=>{
    if(req.url==='/__network'){
      const moduleBase=mode==='fishing'?'/modules/naval':'',mount=mode==='fishing'?"import {mountFishing as mount,HttpFishingTransport} from '/modules/fishing/src/client.mjs';":mode==='arcade'?"import {mountBountyCampaign as mount} from '/src/arcade-client.mjs';":"import {mountShipWars as mount} from '/src/avatar-client.mjs';";
      res.setHeader('Content-Type','text/html');return res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">
        import {ShipWarsRenderer} from '${moduleBase}/src/renderer.mjs';
        ${mount}
        const nativeFetch=globalThis.fetch.bind(globalThis);window.sentInputs=0;
        globalThis.fetch=(url,options)=>{if(String(url).endsWith('/api/input'))sentInputs++;return nativeFetch(url,options);};
        window.stats={frames:[],ages:[],corrections:[],presses:[],active:false};
        const update=ShipWarsRenderer.prototype.update,frame=ShipWarsRenderer.prototype.frame;
        ShipWarsRenderer.prototype.update=function(...args){window.renderer=this;window.state=args[0];const result=update.apply(this,args);if(stats.active)stats.corrections.push(Math.hypot(this.walker.error.x,this.walker.error.y));return result;};
        ShipWarsRenderer.prototype.frame=function(now,...args){
          const before=this.walker.actor?.local,anchor=before?{...before}:null,result=frame.call(this,now,...args);
          if(stats.active){stats.frames.push(now);stats.ages.push(Math.max(0,now-this.walker.received));}
          const press=stats.presses.at(-1),position=this.predictedPlayer?.local;
          if(press&&!press.first&&now>=press.at){(press.trace??=[]).push({now,wall:performance.now(),received:this.walker.received,walkerNow:this.walker.now,input:this.walker.input,position:position?{...position}:null});press.frames++;if(position&&Math.hypot(position.x-press.x,position.y-press.y)>1e-5){press.first=performance.now()-press.at;press.anchor=anchor;}}
          return result;
        };
        document.documentElement.addEventListener('keydown',e=>{if(e.key==='d'&&!e.repeat&&stats.active){const p=renderer.walker.sample(performance.now()).local;stats.presses.push({at:performance.now(),x:p.x,y:p.y,frames:0});setTimeout(()=>document.documentElement.dispatchEvent(new KeyboardEvent('keyup',{key:'d',code:'KeyD',bubbles:true})),80);}},true);
        window.game=await mount({element:document.querySelector('#game')${roomCheck?",transport:new class extends HttpFishingTransport{connect(options){return super.connect({...options,embark:false});}}()":''}});
      </script>`);
    }
    if(req.url?.startsWith('/api/events')){
      net.streams++;const write=res.write.bind(res);
      res.write=(chunk,...args)=>{
        if(net.silent)return true;
        net.bytes+=Buffer.byteLength(chunk);
        if(!net.rtt)return write(chunk,...args);
        later(()=>{if(!res.destroyed&&!res.writableEnded)write(chunk,...args);},net.rtt/2);return true;
      };
    }
    if(req.url==='/api/input'&&net.rtt){
      const end=res.end.bind(res);res.end=(...args)=>{later(()=>{if(!res.destroyed)end(...args);},net.rtt/2);return res;};
      later(()=>{if(!res.destroyed)void original(req,res);},net.rtt/2);
    }else void original(req,res);
  });
  try{
    const address=await app.listen(0),eventStart=browser.events.length;
    await browser.navigate(`http://127.0.0.1:${address.port}/__network`);
    if(mode==='arcade'){
      await wait("Boolean(document.querySelector('#board'))");await click('#board');
      await wait("Boolean(document.querySelector('[data-slot=\"1\"]'))");await click('[data-slot="1"]');
      await wait("Boolean(document.querySelector('.cp-main-actions'))");await click('.cp-main-actions button:last-child');
      await wait("document.querySelectorAll('.atlas-node').length===6");await click('[data-act="0"]');await click('[data-difficulty="story"]');await click('.atlas-launch');
    }else{await wait("Boolean(document.querySelector('[data-hero=\"corsair\"]'))");await click('[data-hero="corsair"]');}
    // The #game element itself is also exposed as window.game before mount resolves.
    await wait('typeof window.game?.dispose==="function"');
    if(roomCheck){
      await wait("Boolean(window.renderer?.walker.actor)&&window.state.phase==='harbor'");
      const other=await fetch(`http://127.0.0.1:${address.port}/api/session`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"heroId":"corsair"}'}).then(r=>r.json());
      await browser.evaluate(`document.querySelector('[data-room-code]').value=${JSON.stringify(other.room.code)};document.querySelector('[data-action=join]').click();`);
      await wait(`document.querySelector('.dw-room strong')?.textContent.trim()===${JSON.stringify(other.room.code)}`);
      await wait('renderer.cameraConnected===true');net.silent=true;await wait('renderer.cameraConnected===false');
      await delay(1100);net.silent=false;await wait('renderer.cameraConnected===true');
      await browser.screenshot('fishing-room-recovered');await browser.evaluate('game.dispose()');
      const errors=browser.events.slice(eventStart).filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(errors,[]);
      console.log(JSON.stringify({mode:'fishing-room',joined:true,staleAndRecovered:true,errors:0}));continue;
    }
    await wait("Boolean(window.renderer?.walker.actor)&&window.state.phase==='live'");
    const world=mode==='fishing'?[...app.rooms.values()][0].match:app.match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team);
    // Isolated, stationary deck fixture after normal boarding; no save edits or combat authority changes.
    world.bots=false;world.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});
    world.environment.effectsAt=()=>({waves:[],vortex:null});
    for(const s of world.ships){s.vx=s.vy=s.omega=s.throttle=0;for(const sail of s.sails)sail.area=0;}
    await browser.evaluate(`renderer.configurePresentation({quality:'low',adaptive:false,cinematic:false});if(renderer.cameraController)renderer.setCameraMode(${JSON.stringify(camera)});`);
    await delay(500);
    if(process.env.NETWORK_WATER_CHECK==='1'&&mode==='naval'){
      await key('keyDown','Escape');await key('keyUp','Escape');
      await wait('document.querySelector(".naval-view-settings").open');
      await click('[name="adaptiveWater"]');
      assert.equal(await browser.evaluate('renderer.presentation.value.adaptiveWater'),true);
      assert.equal(await browser.evaluate('JSON.parse(localStorage.getItem("tibiacamp.naval-view.v1")).adaptiveWater'),true);
      await browser.screenshot('water-settings');
      const scene=await browser.evaluate('({width:renderer.canvas.width,height:renderer.canvas.height,dpr:renderer.dpr})');
      await browser.evaluate('for(let n=0;n<60;n++)renderer.presentation.observe(40,.1,{waterActive:true});');
      assert.ok(await browser.evaluate('renderer.presentation.water.scale<1'));
      assert.deepEqual(await browser.evaluate('({width:renderer.canvas.width,height:renderer.canvas.height,dpr:renderer.dpr})'),scene);
      await browser.evaluate('{const select=document.querySelector("[name=waterPixelSize]");select.value="2";select.dispatchEvent(new Event("input",{bubbles:true}));for(let n=0;n<60;n++)renderer.presentation.observe(40,.1,{waterActive:true});}');
      assert.equal(await browser.evaluate('renderer.presentation.water.scale'),1);
      await browser.evaluate('{const select=document.querySelector("[name=waterPixelSize]");select.value="1";select.dispatchEvent(new Event("input",{bubbles:true}));}');
      await click('[name="adaptiveWater"]');await key('keyDown','Escape');await key('keyUp','Escape');
    }
    for(const rtt of (process.env.NETWORK_RTTS??'0,80,150,250').split(',').map(Number)){
      if(process.env.NETWORK_PROFILE==='1')console.log(JSON.stringify({fixtureProbe:mode,oldPointClear:walkable({x:-1,y:1,z:.85},shipObjects(ship),ship),forwardPathClear:[0,.25,.5,.75,1].every(dx=>walkable({x:-1+dx,y:1,z:.85},shipObjects(ship),ship))}));
      net.rtt=rtt;if(actor.dead)world.respawnActor(actor);world.releaseActor(actor);actor.local={x:-1,y:1};actor.destination=null;actor.path=[];
      await delay(500+rtt);net.bytes=0;
      await browser.evaluate("stats={frames:[],ages:[],corrections:[],presses:[],active:true};renderer.canvas.focus();");
      if(process.env.NETWORK_PROFILE==='1'){await browser.send('Profiler.enable');await browser.send('Profiler.start');}
      const started=performance.now();
      for(let n=0;n<3;n++){await wait('performance.now()-renderer.walker.received<150&&renderer.walker.movable()');await key('keyDown');await delay(180);await key('keyUp');await delay(220+rtt);}
      // Release immediately on blur, including a request already in flight.
      await key('keyDown');await browser.evaluate("window.dispatchEvent(new Event('blur'))");await delay(150+rtt*2);
      assert.equal(actor.input.moveX,0,`${mode}: blur releases controls`);await key('keyUp');
      const stats=await browser.evaluate('stats.active=false;JSON.parse(JSON.stringify(stats))'),seconds=(performance.now()-started)/1000;
      if(process.env.NETWORK_PROFILE==='1'){const {profile}=await browser.send('Profiler.stop');await writeFile(resolve(folder,mode+'-'+rtt+'.cpuprofile'),JSON.stringify(profile));}
      const presses=stats.presses.slice(0,3);assert.equal(presses.length,3);
      if(!presses.every(p=>p.first>0&&p.frames===1))console.log(JSON.stringify({diagnostic:{mode,rtt,presses,actor:{local:actor.local,dead:actor.dead,hp:actor.hp,water:actor.water,knockdown:actor.knockdown,knockback:actor.knockback},ship:{phase:ship.phase,hp:ship.hp},client:await browser.evaluate('({input:renderer.walker.input,actor:renderer.walker.actor,receivedAge:performance.now()-renderer.walker.received})')}}));
      assert.ok(presses.every(p=>p.first>0&&p.frames===1),`${mode} ${rtt}ms: ${JSON.stringify(presses)}`);
      const intervals=stats.frames.slice(1).map((time,n)=>time-stats.frames[n]);
      const row={mode,rttMs:rtt,fixture:`stationary deck; low quality; ${camera} when available`,pressToFirstFrameMs:presses.map(p=>p.first),firstAvailableFrame:presses.map(p=>p.frames),correctionOffsetP95M:percentile(stats.corrections,.95),snapshotReceiveAgeP95Ms:percentile(stats.ages,.95),wireBytesPerSecond:net.bytes/seconds,frameIntervalP95Ms:percentile(intervals,.95),frames:stats.frames.length};
      report.push(row);console.log(JSON.stringify(row));await writeFile(resolve(folder,'network.json'),JSON.stringify(report,null,2));
    }
    // Let already scheduled downlink packets arrive before waiting for the stale transition.
    net.rtt=0;net.silent=true;const streams=net.streams;
    await wait('renderer.cameraConnected===false');
    await delay(1100);net.silent=false;await wait('renderer.cameraConnected===true');assert.ok(net.streams>streams,`${mode}: reconnect baseline`);
    await key('keyDown');
    await browser.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));");
    await delay(400);assert.equal(actor.input.moveX,0,`${mode}: hidden page releases controls`);assert.equal(actor.destination,null);
    await browser.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));");await key('keyUp');
    await browser.screenshot(mode+'-network');
    if(mode==='naval'){
      await browser.evaluate(`window.timeoutProbe={failed:false,replayed:0};window.originalInput=game.transport.input.bind(game.transport);
        game.transport.input=input=>{if(input.fire&&!timeoutProbe.failed){timeoutProbe.failed=true;return new Promise((_,reject)=>setTimeout(()=>reject(Error('Simulated ambiguous input timeout')),80));}if(timeoutProbe.failed&&input.fire)timeoutProbe.replayed++;return originalInput(input);};
        document.documentElement.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true}));
        setTimeout(()=>document.documentElement.dispatchEvent(new KeyboardEvent('keyup',{key:' ',code:'Space',bubbles:true})),30);`);
      await delay(350);assert.deepEqual(await browser.evaluate('timeoutProbe'),{failed:true,replayed:0});
      await browser.evaluate('game.transport.input=originalInput');
    }
    await browser.evaluate('game.dispose()');
    const sent=await browser.evaluate('sentInputs');await delay(150);assert.equal(await browser.evaluate('sentInputs'),sent,`${mode}: disposal cancels sends`);
    const errors=browser.events.slice(eventStart).filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');
    assert.deepEqual(errors,[],`${mode}: browser errors`);
  }finally{for(const timer of pending)clearTimeout(timer);await app.close();store?.close();}
}}finally{await browser.close();}
