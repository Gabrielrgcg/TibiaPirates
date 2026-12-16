import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {starterBoat,expandBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {reviewBrowser} from './review-browser.mjs';
const folder=resolve(process.argv[2]??'build/ship-construction-integration/decks-browser');await mkdir(folder,{recursive:true});
let boat=starterBoat();while(boat.length<29)boat=expandBoat(boat,'length').boat;while(boat.width<11)boat=expandBoat(boat,'width').boat;
boat=editBoat(boat,{action:'deck',mode:'two-deck'}).boat;boat=editBoat(boat,{action:'place',itemId:'helm',placement:{...boat.items.find(i=>i.id==='helm').placement,deck:1}}).boat;
const app=createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:{layout:checkBoat(boat).layout}}}}),browser=await reviewBrowser(folder),report={checks:[],errors:[]};
const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{if(req.url==='/__decks'){res.setHeader('Content-Type','text/html');res.end(`<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">import {mountShipWars} from '/src/avatar-client.mjs';mountShipWars({element:document.querySelector('#game')}).then(g=>window.review=g);</script>`);}else original(req,res);});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const wait=async expression=>{const end=Date.now()+45000;while(Date.now()<end){if(await browser.evaluate(expression))return;await pause(150);}throw Error('Timeout: '+expression);};
const hold=async(key,ms)=>{await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});await pause(ms);await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});};
async function walkUntil(key,expression){
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});
 try{await wait(expression);}finally{await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});}
}
try{
 const address=await app.listen(0);await browser.navigate(`http://127.0.0.1:${address.port}/__decks`);await wait("Boolean(document.querySelector('[data-hero=corsair]'))");await browser.evaluate("document.querySelector('[data-hero=corsair]').click()");await wait("Boolean(window.review?.state?.crew.some(a=>!a.bot))");
 const world=app.match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team),stair=ship.layout.construction.stairs[0];world.crew=[actor];world.creatures=[];for(const other of world.ships)if(other!==ship)Object.assign(other,{x:400,y:400,vx:0,vy:0});world.releaseActor(actor);Object.assign(ship,{x:100,y:100,heading:0,turnRate:0,vx:0,vy:0,throttle:0});for(const sail of ship.sails)sail.area=0;
 actor.local={x:stair.x-stair.run/2-.25,y:stair.y,z:.85};await pause(300);await browser.evaluate('window.review.renderer.canvas.focus()');await walkUntil('d',"window.review.state.crew.some(a=>!a.bot&&a.local.z>=3.99)");await pause(300);
 assert.equal(actor.local.z,4);assert.ok(!actor.water&&!actor.dead);await browser.screenshot('01-upper-after-walking-stairs');
 const point=await browser.evaluate("window.review.renderer.objectScreenPosition('helm')");assert.ok(point);
 for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
 await wait("window.review.state.crew.some(a=>!a.bot&&a.stationId==='helm')");assert.equal(actor.stationId,'helm');await browser.screenshot('02-upper-helm-operated');
 report.checks.push('real D input walks continuously from cannon deck up the stairs; normal click approaches and operates upper helm');
 world.releaseActor(actor);actor.local={x:stair.x+stair.run/2+.25,y:stair.y,z:4};await pause(300);await browser.evaluate('window.review.renderer.canvas.focus()');await walkUntil('a',"window.review.state.crew.some(a=>!a.bot&&a.local.z<=.86)");await pause(300);assert.equal(actor.local.z,.85);assert.ok(!actor.water&&!actor.dead);await browser.screenshot('03-lower-after-descending');
 await hold('c',30);await pause(1300);await browser.screenshot('04-lower-perspective-cutaway');
 report.checks.push('real A input descends to cannon deck, automatic cutaway follows occupied floor in both cameras');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;report.client=await browser.evaluate('window.review?.state?.crew.find(a=>!a.bot)').catch(()=>null);report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);await browser.screenshot('failure').catch(()=>{});throw error;}finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();}
