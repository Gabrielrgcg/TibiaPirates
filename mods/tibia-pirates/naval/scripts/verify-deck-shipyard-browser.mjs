import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {starterBoat,expandBoat,editBoat} from '../src/campaign-shipyard.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve(process.argv[2]??'build/deck-shipyard-20261113/browser');await mkdir(output,{recursive:true});
let boat=starterBoat();while(boat.length<14)boat=expandBoat(boat,'length').boat;while(boat.width<7)boat=expandBoat(boat,'width').boat;boat=editBoat(boat,{action:'deck',mode:'raised'}).boat;
const store=new BountyStore();let profile=store.createCampaign('review',1);profile=store.saveCampaign('review',{...profile,boat,gold:10000000});
const app=createBountyCampaignServer({enabled:true,store,authenticate:()=>({playerId:'review',name:'Reviewer'})}),browser=await reviewBrowser(output),report={checks:[]};
const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
app.server.on('request',(req,res)=>{
 if(req.url!=='/__deck-yard'){original(req,res);return;}
 res.setHeader('Content-Type','text/html');res.end(`<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="/web/campaign-port.css"><style>html,body,#game{margin:0;height:100%;width:100%;overflow:hidden}#yard{position:fixed;inset:0;z-index:999;background:#071c27;color:#eadcc0}#yard:empty{display:none}</style><div id="game"></div><div id="yard"></div><script type="module">import {mountShipWars} from '/src/avatar-client.mjs';import {campaignShipyard} from '/src/campaign-shipyard-ui.mjs';window.game=await mountShipWars({element:document.querySelector('#game'),presentation:{quality:'low',adaptive:false},maxFps:30});window.showYard=()=>{window.yardClosed=false;window.yard=campaignShipyard({profile:game.state.campaign.profile,painter:game.renderer.painter,onCommand:async command=>{const p=game.state.campaign.profile,result=await game.transport.request('campaign',{campaignId:p.id,revision:p.revision,...command});game.resetView(result.state);},onClose:()=>{window.yardClosed=true;yard.dispose();}});document.querySelector('#yard').append(yard.element);};</script>`);
});
const pause=ms=>new Promise(r=>setTimeout(r,ms)),wait=expression=>browser.wait(()=>browser.evaluate(expression));
async function click(selector){await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
async function place(id,x,y,deck){
 await click('#yard [data-item="'+id+'"]');
 await browser.evaluate(`(()=>{for(const [s,v]of [['[data-x]',${x}],['[data-y]',${y}],['[data-level]',${deck}]]){const n=document.querySelector('#yard '+s);n.value=v;n.dispatchEvent(new Event('change'));}})()`);
 await wait("document.querySelector('#yard [data-fix]')?.disabled===false");await click('#yard [data-fix]');await pause(100);
}
try{
 const address=await app.listen(0);await browser.navigate(`http://127.0.0.1:${address.port}/__deck-yard`);
 await wait("Boolean(document.querySelector('[data-hero=corsair]'))");await click('[data-hero=corsair]');await wait('Boolean(window.game?.transport?.request)');
 await browser.evaluate(`game.transport.request('campaign',{action:'load',campaignId:${JSON.stringify(profile.id)}}).then(r=>game.resetView(r.state))`);
 await browser.evaluate(`game.transport.request('campaign',{action:'sail',campaignId:${JSON.stringify(profile.id)},revision:${profile.revision}}).then(r=>game.resetView(r.state))`);
 const w=app.match,a=w.crew.find(a=>!a.bot),ship=w.ships[0];w.bots=false;w.crew=[a];w.creatures=[];w.marine.creatures=[];ship.heading=0;ship.vx=ship.vy=ship.throttle=0;ship.sails.forEach(s=>s.maxArea=s.deployment=0);
 await browser.evaluate(`(()=>{const h=game.renderer,frame=h.drawFrame,deck=h.drawDeck,paint=h.painter.draw;h.drawFrame=function(...args){this.reviewDecks=[];this.reviewOrder=[];return frame.apply(this,args);};h.drawDeck=function(ship,part,...args){if(ship.team==='azure'&&part.deck===1){this.reviewDecks.push([part.x,part.y,part.z]);this.reviewOrder.push('upper-deck');}return deck.call(this,ship,part,...args);};h.painter.draw=function(...args){if(String(args[7]).startsWith('azure:'))h.reviewOrder.push(args[1]);return paint.apply(this,args);};})()`);
 for(const x of [-5.5,5.5]){
  w.releaseActor(a);a.flight={x:ship.x+x,y:ship.y,z:15,vx:0,vy:0,vz:-6,baseVx:0,baseVy:0};
  await wait('game.state.crew.some(a=>!a.bot&&a.flight)');
  await wait(`game.state.crew.some(a=>!a.bot&&!a.flight&&a.local.z===4&&Math.sign(a.local.x)===${Math.sign(x)})`);await pause(300);
  const frame=await browser.evaluate(`(()=>{const h=game.renderer,a=h.predictedPlayer??h.viewState.crew.find(a=>!a.bot);return {local:a.local,drawn:h.reviewDecks,order:h.reviewOrder,actorZ:a.z};})()`);
  assert.equal(frame.local.z,4);assert.ok(frame.drawn.some(([cx,cy])=>Math.abs(cx-frame.local.x)<=.5&&Math.abs(cy-frame.local.y)<=.5),JSON.stringify(frame));
  assert.ok(frame.order.indexOf('upper-deck')>frame.order.findLastIndex(name=>name.startsWith('construction-hull-')),'upper floor must cover the lower hull sprites');
  await browser.screenshot(x<0?'raised-aft-upper-floor':'raised-bow-upper-floor');report.checks.push({floor:x<0?'aft':'bow',...frame});
 }
 const stair=ship.layout.construction.stairs.find(s=>s.rotation===0);
 w.releaseActor(a);a.local={x:stair.x-stair.run/2-.25,y:stair.y,z:.85};await pause(250);await browser.evaluate('game.renderer.canvas.focus()');
 const key=(key,type)=>browser.send('Input.dispatchKeyEvent',{type,key,code:key===' '?'Space':'Key'+key.toUpperCase(),windowsVirtualKeyCode:key===' '?32:key.toUpperCase().charCodeAt(0)});
 await key('d','keyDown');try{await wait('game.state.crew.some(a=>!a.bot&&a.local.z===4)');}finally{await key('d','keyUp');}
 await key(' ','keyDown');await wait('game.state.crew.some(a=>!a.bot&&a.flight)');assert.equal(a.jump.height,1.2);await key(' ','keyUp');
 await wait('game.state.crew.some(a=>!a.bot&&!a.flight&&a.local.z===4)');await pause(300);
 assert.equal(a.local.z,4);assert.ok(await browser.evaluate("game.renderer.reviewDecks.some(([x,y])=>Math.abs(x-game.state.crew.find(a=>!a.bot).local.x)<=.5&&Math.abs(y-game.state.crew.find(a=>!a.bot).local.y)<=.5)"));
 await browser.screenshot('instant-jump-visible-upper-floor');report.checks.push('walked up stairs, real instant 1.2m Space jump and stable rendered upper-floor landing on even-length raised hull');
 await browser.evaluate("game.transport.request('campaign',{action:'harbor'}).then(r=>game.resetView(r.state))");await browser.evaluate('showYard()');
 const before=store.loadCampaign('review',profile.id);
 for(const id of ['helm','rigging']){await click('#yard [data-item="'+id+'"]');await click('#yard [data-store]');}
 assert.deepEqual(store.loadCampaign('review',profile.id),before);
 await click('#yard [data-close]');assert.equal(await browser.evaluate('window.yardClosed'),false);assert.match(await browser.evaluate("document.querySelector('#yard .cp-yard-error').textContent"),/steering wheel/i);
 await browser.screenshot('missing-wheel-save-warning');
 await place('rigging',-5.5,1.5,1);await place('helm',-5.5,0,1);await browser.screenshot('upper-deck-equipment-draft');
 assert.deepEqual(store.loadCampaign('review',profile.id),before);await click('#yard [data-close]');await wait('window.yardClosed');
 let saved=store.loadCampaign('review',profile.id);assert.equal(saved.gold,before.gold);assert.equal(saved.boat.items.find(i=>i.id==='helm').placement.deck,1);assert.equal(saved.boat.items.find(i=>i.id==='rigging').placement.deck,1);
 await browser.evaluate('showYard()');for(const id of ['helm','rigging']){await click('#yard [data-item="'+id+'"]');await click('#yard [data-store]');}
 await place('rigging',-3,0,0);await place('helm',-5.5,0,0);await click('#yard [data-close]');await wait('window.yardClosed');
 saved=store.loadCampaign('review',profile.id);assert.equal(saved.boat.items.find(i=>i.id==='helm').placement.deck,0);assert.equal(saved.boat.items.find(i=>i.id==='rigging').placement.deck,0);
 await browser.evaluate('showYard()');await click('#yard [data-item="helm"]');await click('#yard [data-store]');await click('#yard [data-discard]');assert.deepEqual(store.loadCampaign('review',profile.id),saved);
 report.checks.push('wheel and starter sail store/reinstall on both decks; missing-wheel save warns and stays open; edits persist once on Save; Discard preserves saved boat and gold');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();store.close();}
