import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createFishingServer} from '../server.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {speciesById} from '../../naval/src/marine-species.mjs';
import {heroProjectileAim,netWaterLanding} from '../../naval/src/net-trajectory.mjs';
import {MAX_NET_CHARGES} from '../../naval/src/hero-loadout.mjs';
import {deckElevation} from '../../naval/src/deck-geometry.mjs';

const client=`import {mountFishing} from '/modules/fishing/src/client.mjs';
const status=document.querySelector('#status'),setup=document.querySelector('#setup'),finish=document.querySelector('#finish');

window.game=await mountFishing({element:document.querySelector('#game'),onExit:()=>location.reload()});
setup.onclick=async()=>{try{const r=await fetch('/__loot/setup',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+game.transport.token,'X-Loot-Preview':'1'},body:'{}'}),d=await r.json();if(!r.ok)throw Error(d.error);game.renderer.followPlayer();game.renderer.canvas.focus();status.textContent='Press 3 to select the net. Aim the landing circle at the sunfish, then left-click to throw.';}catch(e){status.textContent=e.message;}};
finish.onclick=async()=>{try{await game.transport.command('development',{action:'finish'});}catch(e){status.textContent=e.message;}};
document.querySelector('#again').onclick=async()=>{try{await game.transport.abandon();game.dispose();location.reload();}catch(e){status.textContent=e.message;}};
setInterval(()=>{const s=game.state,n=s.cargo?.length??0;finish.disabled=s.phase!=='live'||n===0;setup.disabled=s.phase!=='live'||n>0;document.querySelector('#count').textContent=n+' fish in hold';if(n&&s.phase==='live')status.textContent='Catch secured! Finish the voyage to see its chest, coins and card.';},150);
`;
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fishing loot preview</title><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden;background:#071c27}#review{position:fixed;left:16px;top:175px;width:235px;z-index:60;padding:16px;color:#f2e2bc;background:#102b34ed;border:1px solid #b39758;border-radius:8px;font:13px/1.5 system-ui}#review small{color:#f0c879;font-size:10px;letter-spacing:.07em}#review h2{font:23px Georgia;margin:7px 0}#review p{margin:10px 0}#review button{display:block;width:100%;margin-top:8px;padding:10px;color:#f8e4b5;background:#30464a;border:1px solid #99804a;border-radius:5px;cursor:pointer}#review button:disabled{opacity:.45;cursor:default}#review output{display:block;margin-top:10px;color:#b9e4d5}@media(max-width:700px){#review{top:95px;width:170px;font-size:11px;padding:10px}}</style><div id="game"></div><aside id="review"><small>PRIVATE TEST SAVE · LOOT PREVIEW</small><h2>Try your first catch</h2><p>Prepare your pirate with Capture net, save, and cast off. Prepare the fish, press <b>3</b> to select the net, move the landing circle onto it, and <b>left-click</b> to throw.</p><button id="setup">1 · Prepare small fish</button><button id="finish" disabled>2 · Finish voyage & see loot</button><button id="again">New test</button><output id="count">0 fish in hold</output><p id="status">The demo guarantees catch/card rolls so you can inspect rewards. Normal play uses chance.</p><small>Separate test wallet. Your regular career is untouched.</small></aside><script type="module" src="/__loot/client.mjs"></script></html>`;

export async function createLootPreview({directory}={}){
 if(!directory)throw Error('Choose an isolated loot-preview save directory.');await mkdir(directory,{recursive:true});
 const app=createFishingServer({development:true,experimentalCameras:true,dataPath:resolve(directory,'loot.sqlite'),expeditionFactory:options=>{
  const world=new FishingExpedition({...options,bots:false,oceanEffects:{waves:[],vortex:null}}),step=world.step.bind(world);
  const pin=()=>{if(!world.lootFish)return;const {fish,point}=world.lootFish;if(!['cargo','secured','lost','dead'].includes(fish.state))Object.assign(fish,{...point,vx:0,vy:0,vz:0,stamina:0});const ship=world.ships[0];ship.x=280;ship.y=256;ship.heading=0;ship.vx=ship.vy=ship.turnRate=ship.throttle=0;};
  world.step=dt=>{pin();step(dt);pin();};return world;
 }});
 const settle=app.store.settle.bind(app.store);app.store.settle=result=>settle(result,()=>0);
 const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
 app.server.on('request',async(req,res)=>{
  const path=new URL(req.url,'http://'+req.headers.host).pathname;
  if(!['/','/__loot/client.mjs','/__loot/setup'].includes(path)){original(req,res);return;}
  const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try{
   if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return json(403,{error:'Same-origin access required.'});
   if(path==='/__loot/setup'){
    if(req.method!=='POST'||req.headers['x-loot-preview']!=='1')return json(405,{error:'Use the preview controls.'});
    let length=0;for await(const part of req){length+=part.length;if(length>1024)return json(413,{error:'Request too large.'});}
    const response=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/development',{method:'POST',headers:{'Content-Type':'application/json',Authorization:req.headers.authorization??''},body:JSON.stringify({action:'inspect'})}),data=await response.json();
    if(!response.ok)return json(response.status,data);const room=app.rooms.get(data.room.code),w=room.match,a=w.crew.find(a=>a.id===data.state.crew.find(a=>!a.bot)?.id);
    if(w.phase!=='live'||a?.heroLoadout.itemId!=='net')return json(409,{error:'Choose Capture net at harbor, then start a voyage.'});
    w.releaseActor(a);a.local={x:-4.5,y:-1.2};a.flight=a.water=a.worldPosition=a.supportLocal=a.supportShipId=a.knockdown=a.restrained=a.ragdoll=a.dead=false;a.lift=0;a.hp=a.maxHp;a.abilities.netCharges=MAX_NET_CHARGES;a.held_utility=false;a.heroEvents=[];a.input={};a.facing=-Math.PI/2;
    w.bots=false;w.crew=[a];w.cargo=[];w.cables=[];w.heroRuntime.projectiles=[];w.krakens.close(w.time);w.leviathans.close(w.creatures);w.creatures=[];
    const ship=w.ships[0];ship.x=280;ship.y=256;ship.heading=0;ship.vx=ship.vy=ship.throttle=ship.turnRate=0;ship.sails.forEach(s=>s.deployment=0);a.z=deckElevation(a.local,ship);w.random=()=>0;
    const aim={x:275.5,y:248,z:0},landing=netWaterLanding(heroProjectileAim(w.heroRuntime.point(a),aim,a.facing),()=>0).landing,fish=w.spawnCreature(speciesById('sea-ocean-sunfish')),point={x:landing.x,y:landing.y,z:-.12};
    Object.assign(fish,{...point,hp:fish.maxHp,stamina:0,attack:null});w.lootFish={fish,point};app.tick();return json(200,{ok:true,fishId:fish.id,point,aim});
   }
   if(!['GET','HEAD'].includes(req.method))return json(405,{error:'Read only.'});
   res.writeHead(200,{'Content-Type':path==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'self'"});res.end(req.method==='HEAD'?undefined:path==='/'?html:client);
  }catch(error){if(!res.headersSent)json(400,{error:error.message});else res.end();}
 });
 return app;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const app=await createLootPreview({directory:resolve(process.argv[2]??'build/fishing-loot-preview')});
 const address=await app.listen(Number(process.env.FISHING_LOOT_PORT??8791),'127.0.0.1');console.log('Private Fishing loot preview: http://127.0.0.1:'+address.port+'/');for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void app.close().then(()=>process.exit()));
}
