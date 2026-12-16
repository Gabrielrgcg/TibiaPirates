import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {starterBoat,expandBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve(process.argv[2]??'build/p45-occlusion/browser');await mkdir(output,{recursive:true});
let boat=starterBoat();while(boat.length<14)boat=expandBoat(boat,'length').boat;while(boat.width<7)boat=expandBoat(boat,'width').boat;boat=editBoat(boat,{action:'deck',mode:'raised'}).boat;
const layout=checkBoat(boat).layout,app=createShipWarsServer({matchOptions:{bots:false,shipLoadouts:{azure:{layout},coral:{layout}}}}),browser=await reviewBrowser(output),report={checks:[]};
const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{
 if(req.url!=='/__occlusion'){original(req,res);return;}
 res.setHeader('Content-Type','text/html');res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">import {mountShipWars} from '/src/avatar-client.mjs';window.game=await mountShipWars({element:document.querySelector('#game'),presentation:{quality:'low',adaptive:false},maxFps:30});</script>`);
});
try{
 const address=await app.listen(0);await browser.navigate(`http://127.0.0.1:${address.port}/__occlusion`);
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('[data-hero=corsair]:not(:disabled)'))"));await browser.evaluate("document.querySelector('[data-hero=corsair]').click()");
 await browser.wait(()=>browser.evaluate("window.game?.state?.phase==='live'&&Boolean(game.renderer.equipment)"));
 await browser.evaluate(`(()=>{
  const h=game.renderer,s=structuredClone(game.state),a=s.crew.find(a=>a.id===h.selected),ship=s.ships.find(s=>s.team===a.team);
  window.review={h,s,a,ship};h.frame=()=>{};h.update=()=>{};h.walker.sample=()=>null;h.snapshots.sample=()=>({state:s,before:s,alpha:1});h.state=s;h.before=s;
  s.oceanEffects={...s.oceanEffects,waves:[],vortex:null};s.time=10;s.effects=[];s.projectiles=[];s.tethers=[];s.crew=[a];s.creatures=[];
  ship.heading=0;ship.x=100;ship.y=100;ship.vx=ship.vy=0;ship.heave=0;ship.deckHoles=[];s.ships=[ship];
  a.local={x:5.5,y:-1,z:4};a.z=4;a.itemSlot=3;a.stationId=null;a.water=null;a.flight=null;a.worldPosition=null;a.supportShipId=null;a.lift=0;
  // Bases just outside the roof expose the old painter-order bug even though point culling passes.
  const additions=[{objectId:'review-wheel',kind:'boat-steering-wheel',x:3.75,y:0,z:.95,rotation:0},{objectId:'review-mortar',kind:'pirate-heavy-mortar',x:3.75,y:1,z:.85,rotation:0},{objectId:'review-rudder',kind:'construction-rudder-large',x:-6.5,y:0,z:.25,rotation:0}];
  ship.mortars=[{id:'review-mortar',x:3.75,y:1,yaw:0,pitch:0,loaded:true}];
  const ally={...structuredClone(a),id:'review-ally',bot:true,local:{x:3.75,y:-1,z:.85},z:.85,hp:50,maxHp:100};
  const boarder={...structuredClone(ally),id:'review-boarder',team:'coral',supportShipId:ship.id,supportLocal:{x:5.5,y:0,z:.85},worldPosition:{x:105.5,y:100,z:.85}};
  review.additions=additions;review.actors=[ally,boarder];review.baseParts=h.assemblyFor(ship).parts;review.hidden=false;
  const originalAssembly=h.assemblyFor(ship),parts=review.baseParts.concat(additions),assembly={parts,decks:parts.filter(p=>p.kind==='deck'),deckHeights:originalAssembly.deckHeights};h.assemblyFor=function(){assembly.objects=parts.filter(p=>p.kind!=='deck'&&(!review.hidden||!additions.includes(p)));return assembly;};
  h.camera={x:100,y:100,zoom:1.8,offsetY:-70};h.cameraReady=true;h.cinematicTarget={x:100,y:100};h.cinematicZoom=1.8;h.zoom=1.8;h.drawInteraction=()=>{};
  const mortar=ship.mortars[0];review.render=()=>{ship.mortars=review.hidden?[]:[mortar];s.crew=review.hidden?[a]:[a,...review.actors];h.drawFrame(10000,0);};
  review.pixels=()=>h.ctx.getImageData(0,0,h.canvas.width,h.canvas.height).data;
  review.mask=()=>{const c=document.createElement('canvas');c.width=h.canvas.width;c.height=h.canvas.height;const ctx=c.getContext('2d'),sh=h.viewShips[0],co=Math.cos(sh.heading),si=Math.sin(sh.heading);ctx.setTransform(h.dpr,0,0,h.dpr,0,0);ctx.fillStyle='white';for(const p of h.assemblyFor(sh).decks.filter(p=>p.deck===1&&!sh.deckHoles.some(q=>q.x===p.x&&q.y===p.y&&q.z===p.z))){ctx.beginPath();for(const [i,[dx,dy]]of (p.outline??[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]).entries()){const x=p.x+dx,y=p.y+dy,q=h.project(sh.x+x*co-y*si,sh.y+x*si+y*co,p.z+sh.heave);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);}ctx.closePath();ctx.fill();}return ctx.getImageData(0,0,c.width,c.height).data;};
 })()`);
 // Allow native sprite/equipment atlases to finish before comparing deterministic frames.
 await browser.evaluate("(async()=>{for(let i=0;i<24;i++){review.render();await new Promise(r=>setTimeout(r,60));}})()");
 for(const heading of [0,.7,2.1]){
  await browser.evaluate(`(async()=>{review.ship.heading=${heading};for(let i=0;i<16;i++){review.render();await new Promise(r=>setTimeout(r,60));}})()`);
  const result=await browser.evaluate(`(()=>{const r=review,h=r.h;r.ship.heading=${heading};r.hidden=false;r.render();const a=r.pixels(),mask=r.mask();r.hidden=true;r.render();const b=r.pixels(),w=h.canvas.width,height=h.canvas.height;let covered=0,leaks=0,exposed=0;const samples=[];for(let y=3;y<height-3;y++)for(let x=3;x<w-3;x++){const i=(y*w+x)*4,inside=[[-3,0],[3,0],[0,-3],[0,3],[0,0]].every(([dx,dy])=>mask[((y+dy)*w+x+dx)*4+3]===255),changed=Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])))>1;if(inside){covered++;if(changed){leaks++;if(samples.length<20)samples.push({x,y,a:[...a.slice(i,i+3)],b:[...b.slice(i,i+3)]});}}else if(changed)exposed++;}r.hidden=false;r.render();return {heading:${heading},covered,leaks,exposed,visibleCrew:h.renderWork.visibleCrew,samples};})()`);
  assert.ok(result.covered>5000,JSON.stringify(result));assert.equal(result.leaks,0,JSON.stringify(result));assert.ok(result.exposed>0,'exposed portions must remain visible');assert.equal(result.visibleCrew,2,'viewer and exposed ally; boarded actor is covered by this ship');
  await browser.screenshot('opaque-upper-deck-'+heading);report.checks.push(result);
 }
 await browser.evaluate(`(()=>{const r=review,h=r.h;r.ship.heading=0;r.hidden=false;const sail={objectId:'review-sail',kind:'lateen-tall',x:-5.5,y:0,z:.85,rotation:0};r.additions.push(sail);h.assemblyFor(r.ship).parts.push(sail);h.assemblyFor(r.ship).geometry=null;r.ship.sails.push({id:'review-sail',deployment:1,trim:0});r.sailMode='full';const draw=h.painter.draw;h.painter.draw=function(...args){if(String(args[7]).includes('review-sail')&&(r.sailMode==='none'||r.sailMode==='top'&&!String(args[7]).endsWith(':above')))return;return draw.apply(this,args);};})()`);
 await browser.evaluate("(async()=>{for(let i=0;i<24;i++){review.render();await new Promise(r=>setTimeout(r,60));}})()");
 const mast=await browser.evaluate(`(()=>{const r=review,h=r.h;r.sailMode='full';r.render();const a=r.pixels(),mask=r.mask();r.sailMode='top';r.render();const b=r.pixels();r.sailMode='none';r.render();const c=r.pixels(),w=h.canvas.width,height=h.canvas.height;let leaks=0,above=0;for(let y=3;y<height-3;y++)for(let x=3;x<w-3;x++){const i=(y*w+x)*4,inside=[[-3,0],[3,0],[0,-3],[0,3],[0,0]].every(([dx,dy])=>mask[((y+dy)*w+x+dx)*4+3]===255);if(inside&&[0,1,2].some(k=>Math.abs(a[i+k]-b[i+k])>1))leaks++;if([0,1,2].some(k=>Math.abs(b[i+k]-c[i+k])>1))above++;}r.sailMode='full';r.render();return {mastBaseLeaks:leaks,visibleAboveDeck:above};})()`);
 assert.equal(mast.mastBaseLeaks,0,JSON.stringify(mast));assert.ok(mast.visibleAboveDeck>20,JSON.stringify(mast));report.checks.push(mast);await browser.screenshot('tall-mast-crosses-roof');
 const variants=await browser.evaluate(`(()=>{const r=review,h=r.h;r.ship.heading=0;r.a.local.z=r.a.z=.85;r.hidden=false;r.render();const cutaway=h.renderWork.visibleCrew;r.a.local.z=r.a.z=4;r.ship.deckHoles=[{x:5.5,y:0,z:4}];r.ship.deckRevision=(r.ship.deckRevision??0)+1;r.render();const hole=h.renderWork.visibleCrew;r.ship.deckHoles=[];r.ship.deckRevision++;r.additions.forEach(p=>p.z=4);r.actors.forEach(a=>{a.local.z=a.z=4;if(a.supportLocal)a.supportLocal.z=4;if(a.worldPosition)a.worldPosition.z=4;});r.render();const upper=h.renderWork.visibleCrew;return {cutaway,hole,upper};})()`);
 assert.equal(variants.cutaway,3);assert.equal(variants.hole,3);assert.equal(variants.upper,3);report.checks.push(variants);await browser.screenshot('equipment-and-crew-upstairs');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();}
