import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {SPECIES} from '../src/catalog.mjs';
import {shipObjects,localToWorld} from '../../naval/src/naval-core.mjs';
import {createLoad} from '../../naval/src/rigid-body.mjs';
import {netContact,netGeometry,STERN_NET} from '../src/stern-net.mjs';
import {actionHudState} from '../../naval/src/action-hud-state.mjs';

function fixture(){const f=new FishingExpedition({seed:42,bots:false}),a=f.join('p'),s=f.ships[0];f.start();f.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});return {f,a,s};}
function operate(f,a,s,side='port'){a.local={...shipObjects(s).find(o=>o.id==='net-'+side).stand};assert.equal(f.interact(a.playerId??a.id,'net-'+side),true);a.inputTime=f.time;}
function control(f,a,value,dt=.1){a.input={...value};a.inputTime=f.time;f.sternNets.control(dt);}
function deploy(f,a,s){operate(f,a,s);control(f,a,{reload:true});control(f,a,{});return s.sternNet;}
function catchAtNet(f,s){const c=f.spawnCreature(SPECIES.find(s=>s.id==='sea-orca')),n=s.sternNet;c.x=n.x;c.y=n.y;c.z=-1;c.stamina=0;c.vx=c.vy=0;f.hookCreature(c,'harpoon-port');return c;}
function contact(f){const loads=new Map([...f.ships,...f.creatures].map(b=>[b.id,createLoad()]));f.sternNets.forces(1/120,loads);f.sternNets.integrate(1/120,loads);return loads;}

test('fishing ships have two reachable stern stations and a stowed standard net',()=>{for(const classId of ['wooden-boat','caravel','galleon']){const f=new FishingExpedition({loadout:{classId,port:'rope',starboard:'chain',winch:'standard'}}),s=f.ships[0];assert.equal(s.sternNet.phase,'stowed');assert.equal(shipObjects(s).filter(o=>o.kind==='stern-net').length,2);}});
test('deployment requires a reachable operator; R is edge triggered',()=>{const {f,a,s}=fixture();control(f,a,{reload:true});assert.equal(s.sternNet.phase,'stowed');const n=deploy(f,a,s);assert.equal(n.phase,'deployed');assert.equal(n.distance,12);control(f,a,{reload:true});control(f,a,{reload:true});assert.equal(n.phase,'stowed');});
test('swept deep panel blocks crossing, permits going around ends and below the bottom',()=>{const n={x:0,y:0,heading:0,z:0};const c={x:2,y:0,z:-5,heading:0,length:2,width:1};assert.ok(netContact(n,c,{...c,x:-2}));assert.equal(netContact(n,{...c,y:9},{...c,x:-2,y:9}),null);assert.equal(netContact(n,{...c,z:-15},{...c,x:-2,z:-15}),null);assert.ok(netContact(n,{...c,x:0},c));});
test('solo and two-crew hauling share a winch and load reduces its speed',()=>{const {f,a,s}=fixture(),n=deploy(f,a,s);control(f,a,{reel:true},1);assert.equal(n.distance,11.5);const b=f.crew.find(b=>b!==a);b.bot=true;operate(f,b,s,'starboard');b.input={reel:true};b.inputTime=f.time;control(f,a,{reel:true},1);assert.equal(n.distance,10.5);n.ropes.forEach(r=>r.tension=r.breakingForce*.5);control(f,a,{reel:true},1);assert.equal(n.distance,10);control(f,a,{payOut:true},100);assert.equal(n.distance,18);});
test('only an exposed, tired, living large catch with own harpoon becomes trapped',()=>{const {f,a,s}=fixture();deploy(f,a,s);const c=catchAtNet(f,s);c.stamina=c.maxStamina;contact(f);assert.equal(s.sternNet.targetId,null);c.stamina=0;contact(f);assert.equal(s.sternNet.targetId,c.id);assert.equal(c.state,'trapped');assert.equal(f.captureWithNet(a,c),false);});
test('either rope cut opens the net and guarantees escape even with harpoons',()=>{const {f,a,s}=fixture(),n=deploy(f,a,s),c=catchAtNet(f,s);contact(f);control(f,a,{cut:true});assert.equal(n.phase,'broken');assert.equal(c.state,'escaping');assert.equal(c.escapeAt,f.time);assert.equal(f.cables.some(t=>t.targetId===c.id),false);assert.equal(f.finish().value,0);});
test('recovery needs eight continuous seconds at a station and clears on stale input',()=>{const {f,a,s}=fixture(),n=deploy(f,a,s);control(f,a,{cut:true});control(f,a,{reload:true},4);assert.equal(n.recovery,4);f.time+=1;f.sternNets.control(1);assert.equal(n.recovery,0);control(f,a,{reload:true},8);assert.equal(n.phase,'stowed');assert.equal(n.ropes.every(r=>!r.broken),true);});
test('large thrown captures are refused; successful hauling lands without RNG and frees the net',()=>{const {f,a,s}=fixture(),n=deploy(f,a,s),c=catchAtNet(f,s);assert.equal(f.captureWithNet(a,c),false);contact(f);n.distance=2;const p=localToWorld(s,{x:-s.sternNet.stern-2,y:0});Object.assign(n,p,{vx:0,vy:0});Object.assign(c,p,{vx:0,vy:0,z:-1});f.random=()=>{throw Error('Landing must not roll');};f.sternNets.land();assert.equal(c.state,'secured');assert.equal(n.targetId,null);assert.equal(f.cables.filter(t=>t.targetId===c.id&&t.tow).length,2);assert.ok(f.finish().value>0);});
test('capacity blocks trapping and death, sinking and completion clear unfinished nets',()=>{const {f,a,s}=fixture(),n=deploy(f,a,s);const c=catchAtNet(f,s);for(let i=0;i<2;i++)f.cables.push({targetId:'secured-'+i,tow:true,shipId:s.id});contact(f);assert.equal(n.targetId,null);f.cables=f.cables.filter(t=>!t.tow);contact(f);assert.equal(n.targetId,c.id);c.hp=0;f.sternNets.land();assert.equal(n.targetId,null);f.finish();assert.equal(n.phase,'stowed');});
test('competition nets never block rival claimed creatures and serialize independently',()=>{const f=new FishingCompetition({teams:['azure','coral'],crewSize:1}),s=f.ships[0],a=f.join('p',{team:s.team});f.start();deploy(f,a,s);const c=catchAtNet(f,s);c.claimedBy='coral';contact(f);assert.equal(s.sternNet.targetId,null);assert.equal(f.snapshot().ships.filter(s=>s.sternNet).length,2);assert.ok(netGeometry(s,s.sternNet,0).length<150);assert.equal(STERN_NET.depth,12);});


test('ordinary server ticks haul a real catch without position edits or capture rolls',()=>{
 const {f,a,s}=fixture();s.sails.forEach(s=>s.deployment=0);const n=deploy(f,a,s),c=catchAtNet(f,s);f.creatures=[c];
 for(let i=0;i<1200&&c.state!=='secured'&&n.phase!=='broken';i++){f.input('p',{reel:true},i+1);f.step(1/30);}
 assert.equal(c.state,'secured');assert.equal(n.phase,'deployed');assert.equal(n.targetId,null);assert.equal(f.cables.filter(t=>t.tow).length,2);assert.ok(f.time<40);
 const result=f.finish();assert.equal(result.catches.length,1);assert.equal(f.finish(),result);
});
test('assigned bot walks to a stern station and human can relieve it',()=>{
 const f=new FishingExpedition({seed:42}),a=f.join('p'),s=f.ships[0];f.start();s.sails.forEach(s=>s.deployment=0);f.assignBot('azure-port',{job:'net',side:'port'});
 for(let i=0;i<180;i++)f.step(1/30);const bot=f.crew.find(a=>a.id==='azure-port');assert.equal(bot.stationId,'net-port');assert.equal(s.sternNet.phase,'deployed');
 a.local={...shipObjects(s).find(o=>o.id==='net-port').stand};assert.equal(f.interact('p','net-port'),true);assert.equal(bot.stationId,null);
});
test('overload snaps a rope; broken rig contributes no further forces',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s);n.ropes[0].length=.1;contact(f);assert.equal(n.phase,'broken');assert.equal(n.ropes[0].broken,true);
 const loads=new Map([[s.id,createLoad()]]);f.sternNets.forces(.01,loads);assert.deepEqual(loads.get(s.id),createLoad());assert.equal(loads.has(n.id),false);
});
test('remote, disconnected and airborne operators cannot haul; reconnect does not repair',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s);a.local={x:3,y:0};control(f,a,{reel:true},1);assert.equal(n.distance,12);f.releaseActor(a);operate(f,a,s);a.flight={};control(f,a,{reel:true},1);assert.equal(n.distance,12);a.flight=null;control(f,a,{cut:true});f.leave('p');f.reconnect('p');assert.equal(n.phase,'broken');assert.equal(n.recovery,0);
});
test('hidden Kraken and summons cannot be trapped; articulated bodies contact the deep panel',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s);const c=catchAtNet(f,s);c.summon=true;contact(f);assert.equal(n.targetId,null);c.summon=false;c.speciesId='sea-kraken';c.krakenRevealed=false;contact(f);assert.equal(n.targetId,null);
 const serpent={x:0,y:0,z:-3,heading:0,width:2,length:28,serpentine:true,bodyPath:[{x:-5,y:0,z:-3},{x:5,y:0,z:-3}]};assert.ok(netContact({x:0,y:0,z:0,heading:0},serpent));
});


test('snapshots own net state and sinking immediately discards an unfinished capture',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s),c=catchAtNet(f,s);contact(f);const snapshot=f.snapshot();n.distance=7;assert.equal(snapshot.ships[0].sternNet.distance,12);assert.ok(JSON.parse(JSON.stringify(snapshot)).ships[0].componentHealth,'retain compact ship serialization');snapshot.ships[0].sternNet.ropes[0].broken=true;assert.equal(n.ropes[0].broken,false);f.damageShip(s.maxHp);assert.equal(n.phase,'stowed');assert.equal(c.state,'escaping');
});


test('deployment refuses a rock across the stern panel',()=>{
 const {f,a,s}=fixture();const x=s.x-s.sternNet.stern-12;f.map={...f.map,islands:[{id:'blocked-net',model:'rock-1',x,y:s.y,z:-.1,heading:0,scale:3}]};operate(f,a,s);control(f,a,{reload:true});assert.equal(s.sternNet.phase,'stowed');
});

test('visible action HUD teaches controls, both rope loads and recovery progress',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s);n.ropes[0].tension=350;n.ropes[1].tension=140;
 let hud=actionHudState(f.snapshot(),s,a,1).interaction;assert.match(hud.title,/net/i);assert.match(hud.status,/Port 50%.*Starboard 20%/);assert.match(hud.detail,/Click.*Q.*X/);
 control(f,a,{cut:true});control(f,a,{reload:true},4);hud=actionHudState(f.snapshot(),s,a,1).interaction;assert.equal(hud.progress,.5);assert.match(hud.detail,/Hold R/);
});

test('a full assigned crew completes time-sliced routes to helm, harpoon and both net ropes',()=>{
 const f=new FishingExpedition({seed:42});f.join('p');f.start();const bots=f.crew.filter(a=>a.bot),target=f.creatures.find(c=>c.speciesId==='sea-whale-shark');
 for(const [i,job]of ['sail','harpoon','net','net'].entries())f.assignBot(bots[i].id,{job,targetId:target.id,x:target.x,y:target.y,side:i===3?'starboard':'port'});
 for(let i=0;i<450;i++)f.step(1/30);
 assert.equal(bots[0].stationId,'helm');assert.equal(bots[1].stationId,'harpoon-port');assert.equal(bots[2].stationId,'net-port');assert.equal(bots[3].stationId,'net-starboard');assert.equal(f.ships[0].sternNet.phase,'deployed');
});

test('the submerged curtain cannot deploy through a rock entirely below the surface',()=>{
 const {f,a,s}=fixture();f.map={...f.map,islands:[{id:'submerged-net-rock',model:'rock-1',x:s.x-s.sternNet.stern-12,y:s.y,z:-8,heading:0,scale:1}]};operate(f,a,s);control(f,a,{reload:true});assert.equal(s.sternNet.phase,'stowed');
});

test('a net bot releases R after recovery so it can deploy the empty rig again',()=>{
 const f=new FishingExpedition({seed:42});f.join('p');f.start();const s=f.ships[0];s.sails.forEach(s=>s.deployment=0);f.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});f.assignBot('azure-port',{job:'net',side:'port'});
 for(let i=0;i<180;i++)f.step(1/30);assert.equal(s.sternNet.phase,'deployed');f.sternNets.break(s);for(let i=0;i<280;i++)f.step(1/30);assert.equal(s.sternNet.phase,'deployed');
});

test('ordinary slow towing absorbs contact over time rather than snapping on a single substep',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s),c=catchAtNet(f,s);n.vx=1;c.x+=.1;contact(f);assert.equal(n.phase,'deployed');assert.equal(n.targetId,c.id);assert.ok(n.ropes.every(r=>r.tension<r.breakingForce));
});

test('landing measures the long animal body at the rail rather than requiring its centre alongside',()=>{
 const {f,a,s}=fixture(),n=deploy(f,a,s),c=catchAtNet(f,s);contact(f);n.distance=2;Object.assign(c,localToWorld(s,{x:-n.stern-4,y:0}),{heading:s.heading,vx:0,vy:0});f.sternNets.land();assert.equal(c.state,'secured');
});
