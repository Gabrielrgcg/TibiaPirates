import test from 'node:test';import assert from 'node:assert/strict';
import {FishingExpedition,segmentCreatureHit} from '../src/simulation.mjs';
import {projectileLaunch} from '../../naval/src/weapon-ballistics.mjs';
import {KrakenPlayerThrows} from '../src/kraken-player.mjs';
import {KrakenEncounters,armAnimation,KRAKEN_ENCOUNTER} from '../src/kraken-encounter.mjs';
import {tentacleSkeleton,TENTACLE_LENGTH} from '../src/tentacle-animation.mjs';
test('real ballistic harpoon enters water once then hooks the targeted submerged fish',()=>{
 const f=new FishingExpedition({seed:42,bots:false,oceanEffects:{waves:[],vortex:null}}),a=f.join('p');f.start();const s=f.ships[0],w=s.harpoons[0],c=f.creatures.find(c=>c.speciesId==='sea-ocean-sunfish');
 Object.assign(s,{heading:0,vx:0,vy:0,turnRate:0});Object.assign(c,{x:s.x+20,y:s.y-12,z:-2,vx:0,vy:0});f.creatures=[c];
 const p={id:'underwater',team:s.team,kind:'harpoon',weaponId:w.id,...projectileLaunch(f,s,w,'harpoon',{aimX:c.x,aimY:c.y,aimZ:c.z},1.4,42)};f.projectiles=[p];
 for(let i=0;i<600&&f.projectiles.length;i++)f.stepFishingProjectiles(1/120);
 assert.equal(f.cables.length,1);assert.equal(f.cables[0].targetId,c.id);assert.equal(f.effects.filter(e=>e.kind==='splash').length,1);
 assert.equal(segmentCreatureHit({x:c.x-10,y:c.y,z:10},{x:c.x+10,y:c.y,z:10},c),null);
});
test('Kraken bounces emit smaller pre-impact splashes and a final entry splash',()=>{
 const f=new FishingExpedition({seed:42,bots:false,oceanEffects:{waves:[],vortex:null}}),a=f.join('p');f.start();
 const throws=new KrakenPlayerThrows(f),arm={id:'test',tip:{x:500,y:400,z:3}};
 throws.launch(a,arm,{mode:'sea',velocity:{x:20,y:0,z:3},angularVelocity:2});
 for(let i=0;i<1200&&a.krakenMotion;i++){f.time+=1/120;throws.step(1/120);}
 const splashes=f.effects.filter(e=>e.kind==='splash');assert.ok(splashes.length>=3);assert.equal(a.krakenMotion,null);
 assert.ok(splashes[0].scale>splashes[1].scale);assert.ok(splashes.every(e=>e.z===0&&e.seed&&e.life>0));
});
test('opening tentacles collide at the actual elevated animated body, not a root cylinder',()=>{
 const k=new KrakenEncounters(),arm={id:'opening',creatureId:'kraken',variant:'spiral',x:30,y:40,heading:.3,reach:KRAKEN_ENCOUNTER.reach,bornAt:0,retractedAt:null,hp:15},time=5;
 k.time=time;k.set('e',{creatureId:'kraken',phase:'tentacles',arms:[arm]});
 const animation=armAnimation(arm,time),p=tentacleSkeleton(arm.variant,animation.clip,Math.floor((animation.time%2.4)*12)/12)[18],scale=arm.reach/TENTACLE_LENGTH;
 const target={x:arm.x+(p.x*Math.cos(arm.heading)-p.y*Math.sin(arm.heading))*scale,y:arm.y+(p.x*Math.sin(arm.heading)+p.y*Math.cos(arm.heading))*scale,z:p.z*scale};
 assert.ok(target.z>3);assert.equal(k.projectileHit({...target,x:target.x-.2},{...target,x:target.x+.2})?.arm.id,arm.id);
 assert.equal(k.projectileHit({...target,z:target.z+20},{...target,x:target.x+.2,z:target.z+20}),null);
});
