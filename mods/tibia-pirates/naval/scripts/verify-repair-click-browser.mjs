import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {reviewBrowser} from './review-browser.mjs';
const output=resolve(process.argv[2]??'build/repair-click-review');await mkdir(output,{recursive:true});
const browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE}),report=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=expression=>browser.wait(()=>browser.evaluate(expression));
const click=selector=>browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
async function key(value){for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:value,code:/^[13]$/.test(value)?'Digit'+value:'Key'+value.toUpperCase(),windowsVirtualKeyCode:value.toUpperCase().charCodeAt(0)});}
try{for(const mode of process.argv.includes('--fishing-only')?['fishing']:['naval','fishing']){
 const app=mode==='naval'?createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null}}}):createFishingServer({development:true,experimentalCameras:true});
 const handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');
 app.server.on('request',(req,res)=>{if(req.url!=='/__repair-review')return handler(req,res);res.setHeader('Content-Type','text/html');res.end(`<!doctype html><html><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">import {${mode==='naval'?'mountShipWars':'mountFishing'} as mount} from '${mode==='naval'?'/src/avatar-client.mjs':'/modules/fishing/src/client.mjs'}';mount({element:document.querySelector('#game'),maxFps:30,presentation:{quality:'low',adaptive:false}}).then(g=>window.game=g).catch(e=>{document.body.dataset.failure=e.stack;});</script></html>`);});
 try{
  const address=await app.listen(0,'127.0.0.1'),start=browser.events.length;await browser.navigate(`http://127.0.0.1:${address.port}/__repair-review`);await wait("Boolean(document.querySelector('[data-hero=corsair]:not(:disabled)'))");await click('[data-hero=corsair]');await click('[data-confirm-hero]');await wait("Boolean(window.game?.state)||Boolean(document.body.dataset.failure)");if(mode==='fishing'&&await browser.evaluate("game.state?.phase==='harbor'")){await click('[data-action=start]');}await wait("window.game?.state?.phase==='live'||Boolean(document.body.dataset.failure)");
  assert.equal(await browser.evaluate('document.body.dataset.failure'),undefined);
  const world=mode==='naval'?app.match:[...app.rooms.values()][0].match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team),id=mode==='naval'?'port-0':ship.harpoons[0].id,components=ship.components.filter(c=>c.objectId===id),part=components.find(c=>!c.parent);
  assert.ok(part);world.bots=false;world.crew=[actor];world.creatures=[];world.releaseActor(actor);ship.heading=0;ship.vx=ship.vy=ship.throttle=0;ship.sails.forEach(s=>s.deployment=0);actor.local={x:part.x,y:part.y+2};actor.facing=-Math.PI/2;actor.z=.85;for(const c of components){c.hp=0;c.destroyed=true;}ship.damageRevision++;
  await wait(`game.state.ships.find(s=>s.id===${JSON.stringify(ship.id)}).components.find(c=>c.id===${JSON.stringify(part.id)}).hp===0`);
  await browser.evaluate('game.renderer.followPlayer();game.renderer.canvas.focus()');await key('3');
  const aim=async()=>{const p=await browser.evaluate(`(()=>{const r=game.renderer,s=r.viewShips.find(s=>s.id===${JSON.stringify(ship.id)}),p=r.project(s.x+${part.x},s.y+${part.y},.85),b=r.canvas.getBoundingClientRect();return{x:p.x+b.x,y:p.y+b.y};})()`);await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',...p});return p;};
  let point=await aim();await wait('Boolean(game.renderer.repairPreview?.pieces.length)');await sleep(600);assert.equal(part.hp,0,'selection never repairs');await browser.screenshot(mode+'-01-broken-model-green-p45');
  await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});await sleep(1100);await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});const hp=part.hp;assert.ok(hp>0&&hp<=19.50001,JSON.stringify({hp}));assert.equal(actor.input.fire,false);await sleep(700);assert.equal(part.hp,hp,'holding or waiting cannot repeat repair');
  await key('1');await wait('!game.renderer.repairPreview');await browser.screenshot(mode+'-02-sword-no-highlight');
  await sleep(800);await key('3');await aim();await wait('Boolean(game.renderer.repairPreview)');await key('c');await wait("game.renderer.cameraPose?.mode==='third'&&game.renderer.cameraPose.opacity===1");
  await browser.evaluate('game.renderer.cameraController.yaw=Math.PI;game.renderer.cameraController.pitch=-.65');await wait('Boolean(game.renderer.repairPreview?.pieces.length)');await browser.screenshot(mode+'-03-green-model-third-person');
  const errors=browser.events.slice(start).filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(errors,[]);report.push({mode,hpPerClick:hp,checks:['select without repair','2m reach','broken intact model preview in P45 and third person','one click one finite swing','no held repeat or weapon fire','sword hides preview'],errors});
 }catch(error){console.error(JSON.stringify(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails)));console.error(await browser.evaluate('document.body.textContent.slice(-1500)'));await browser.screenshot(mode+'-failure');throw error;}finally{await browser.navigate('about:blank');await app.close();}
}}catch(error){report.push({failure:error.stack,ui:await browser.evaluate('document.body.textContent.slice(-1000)').catch(()=>null)});await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();}
console.log(JSON.stringify(report,null,2));
