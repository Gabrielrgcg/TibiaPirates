import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {shipObjects} from '../src/simulation.mjs';
import {reviewBrowser} from './review-browser.mjs';
const output=resolve(process.argv[2]??'build/oar-hold-review');await mkdir(output,{recursive:true});
const browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE}),report=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),wait=e=>browser.wait(()=>browser.evaluate(e)),click=s=>browser.evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);
const key=(value,type)=>browser.send('Input.dispatchKeyEvent',{type,key:value,code:'Key'+value.toUpperCase(),windowsVirtualKeyCode:value.toUpperCase().charCodeAt(0)});
try{for(const mode of ['naval','fishing']){
 const app=mode==='naval'?createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null}}}):createFishingServer({development:true,experimentalCameras:true});
 const handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{if(req.url!=='/__oar')return handler(req,res);res.setHeader('Content-Type','text/html');res.end(`<!doctype html><html><link rel="icon" href="data:,"><style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="root"></div><script type="module">import {${mode==='naval'?'mountShipWars':'mountFishing'} as mount} from '${mode==='naval'?'/src/avatar-client.mjs':'/modules/fishing/src/client.mjs'}';mount({element:document.querySelector('#root'),maxFps:30,presentation:{quality:'low',adaptive:false}}).then(g=>window.game=g).catch(e=>window.failure=e.stack);</script></html>`);});
 try{
  const address=await app.listen(0,'127.0.0.1'),start=browser.events.length;await browser.navigate(`http://127.0.0.1:${address.port}/__oar`);await wait("Boolean(document.querySelector('[data-hero=corsair]:not(:disabled)'))");await click('[data-hero=corsair]');await click('[data-confirm-hero]');await wait('Boolean(window.game||window.failure)');assert.equal(await browser.evaluate('window.failure'),undefined);
  if(mode==='fishing'&&await browser.evaluate("game.state.phase==='harbor'"))await click('[data-action=start]');await wait("game.state.phase==='live'");
  const world=mode==='naval'?app.match:[...app.rooms.values()][0].match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team);world.bots=false;world.crew=[actor];world.creatures=[];world.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});ship.sails.forEach(s=>s.deployment=0);ship.throttle=0;
  for(const side of ['port','starboard']){
   if(side==='starboard'){await key('c','keyDown');await key('c','keyUp');await wait("game.renderer.cameraPose?.mode==='third'&&game.renderer.cameraPose.opacity===1");}
   const oar=shipObjects(ship).find(o=>o.kind==='oar'&&o.side===side);world.releaseActor(actor);actor.local={...oar.interactionPoint};actor.z=oar.z;ship.heading=ship.vx=ship.vy=ship.turnRate=0;
   await sleep(400);await browser.evaluate('game.renderer.canvas.focus();game.renderer.followPlayer()');assert.equal(actor.stationId,null);await key('e','keyDown');
   await wait(`game.state.ships.find(s=>s.id===${JSON.stringify(ship.id)}).oars.some(o=>o.id===${JSON.stringify(oar.id)}&&o.active)`);assert.equal(actor.stationId,oar.id);assert.equal(actor.input.useHeld,true);assert.equal(actor.input.interact,false,'E hold does not issue a latched interact command');await sleep(200);assert.ok(ship.turnRate*(side==='port'?1:-1)>0);await browser.screenshot(mode+'-'+side+'-hold-E-rowing');
   await key('e','keyUp');await wait(`game.state.crew.find(a=>!a.bot).stationId===null&&!game.state.ships.find(s=>s.id===${JSON.stringify(ship.id)}).oars.some(o=>o.active)`);assert.equal(actor.stationId,null);assert.equal(ship.oars.find(o=>o.id===oar.id).force,0);report.push({mode,side,view:side==='port'?'p45':'third',heldRows:true,releaseStops:true});
  }
  const errors=browser.events.slice(start).filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(errors,[]);
 }catch(error){console.error(JSON.stringify(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails)));await browser.screenshot(mode+'-failure');throw error;}finally{await browser.navigate('about:blank');await app.close();}
}}catch(error){report.push({failure:error.stack});throw error;}finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();}
console.log(JSON.stringify(report,null,2));
