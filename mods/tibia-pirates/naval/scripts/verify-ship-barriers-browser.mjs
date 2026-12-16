import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {starterBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {componentByRole,pieceDamageId} from '../src/component-damage.mjs';
import {reviewBrowser} from './review-browser.mjs';
const folder=resolve(process.argv[2]??'build/ship-barriers/browser');await mkdir(folder,{recursive:true});
const boat=editBoat({...starterBoat(),length:19,width:7},{action:'deck',mode:'two-deck'}).boat;
const app=createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:{layout:checkBoat(boat).layout}}}}),browser=await reviewBrowser(folder),report={checks:[],errors:[]};
const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{if(req.url==='/__barriers'){res.setHeader('Content-Type','text/html');res.end(`<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">import {mountShipWars} from '/src/avatar-client.mjs';mountShipWars({element:document.querySelector('#game')}).then(g=>window.review=g);</script>`);}else original(req,res);});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const wait=async expression=>{const end=Date.now()+45000;while(Date.now()<end){if(await browser.evaluate(expression))return;await pause(100);}throw Error('Timeout: '+expression);};
async function hold(key,ms){await browser.evaluate('window.review.renderer.canvas.focus()');await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});try{await pause(ms);}finally{await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});}}
try{
 const address=await app.listen(0);await browser.navigate(`http://127.0.0.1:${address.port}/__barriers`);await wait("Boolean(document.querySelector('[data-hero=corsair]'))");await browser.evaluate("document.querySelector('[data-hero=corsair]').click()");await wait("Boolean(window.review?.state?.crew.some(a=>!a.bot))");
 const world=app.match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team);world.crew=[actor];world.creatures=[];for(const other of world.ships)if(other!==ship)Object.assign(other,{x:400,y:400,vx:0,vy:0});
 const reset=async point=>{world.respawnActor(actor);world.releaseActor(actor);Object.assign(ship,{x:100,y:100,heading:0,turnRate:0,vx:0,vy:0,throttle:0});for(const sail of ship.sails)sail.area=0;actor.local={...point};await pause(350);};
 await reset({x:.5,y:-3,z:.85});await hold('s',1000);assert.equal(actor.water,null);assert.ok(actor.local.y>-3.5);await browser.screenshot('01-intact-lower-wall');report.checks.push('real S input stops at the lower hull wall, including its visual cutaway');
 await reset({x:.5,y:3,z:4});await hold('w',1000);assert.equal(actor.water,null);assert.equal(actor.local.z,4);assert.ok(actor.local.y<3.5);await browser.screenshot('02-intact-upper-handrail');report.checks.push('real W input stops at an upper rail; perimeter includes bow and stern');
 await reset({x:.5,y:3,z:4});world.knockbackActor(actor,{x:0,y:25},.15);await pause(200);assert.equal(actor.water,null);assert.ok(actor.ragdoll&&actor.knockdown);await browser.screenshot('03-ragdoll-rail-contact');report.checks.push('authoritative blast impulse ragdolls the player but the intact rail still collides');
 const rail=ship.layout.structures.find(p=>p.kind==='construction-deck-rail'&&p.y>0&&Math.abs(p.x)<1),component=componentByRole(ship,pieceDamageId(rail),'hull');
 component.hp=0;component.destroyed=true;ship.damageRevision++;await reset({x:rail.x,y:3,z:4});await hold('w',1000);assert.ok(actor.water);await browser.screenshot('04-broken-rail-fall');report.checks.push('destroying that same rail permits a normal player fall through the visible gap');
 component.hp=component.maxHp;component.destroyed=false;ship.damageRevision++;await reset({x:rail.x,y:3,z:4});await hold('w',1000);assert.equal(actor.water,null);report.checks.push('repairing the rail restores the same collision');
 await hold('c',25);await pause(1000);await browser.screenshot('05-repaired-rail-perspective');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);report.client=await browser.evaluate('window.review?.state?.crew.find(a=>!a.bot)').catch(()=>null);await browser.screenshot('failure').catch(()=>{});throw error;}finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();}
