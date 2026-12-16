import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {speciesById} from '../src/catalog.mjs';
import {createLoad} from '../../naval/src/rigid-body.mjs';
import {LINKED_KRAKEN,linkedArmRoot,linkedArmPoints,linkedTargetPoint} from '../src/linked-kraken.mjs';
import {localToWorld} from '../../naval/src/naval-core.mjs';
const fixture=(competition=false)=>{
  const f=competition?new FishingCompetition({seed:42,linkedKraken:true,crewSize:5}):new FishingExpedition({seed:42,linkedKraken:true});
  const player=f.join('captain',{team:'azure'}),ship=f.ships[0],c=f.creatures.find(c=>c.speciesId==='sea-kraken')??f.spawnCreature(speciesById('sea-kraken'));
  f.creatures=[c];Object.assign(c,{x:ship.x+14,y:ship.y,heading:Math.PI,nextAttack:999,z:-.5});f.start();f.stepEncounters(0);
  return {f,player,ship,c,e:f.krakens.get(c.id)};
};
const advance=(x,t)=>{const dt=t-x.f.time;x.f.time=t;x.f.stepEncounters(dt);};
test('linked encounter has eight independent body-linked arms and no planted opening roots',()=>{
  const x=fixture();assert.equal(x.e.rigged,true);assert.equal(x.e.phase,'revealed');assert.equal(x.e.arms.length,8);
  const a=x.e.arms[0],before=linkedArmRoot(x.e,a);x.c.x+=2;x.c.heading+=.3;advance(x,.1);assert.notDeepEqual(linkedArmRoot(x.e,a),before);
  for(const arm of x.e.arms){const points=linkedArmPoints(x.e,arm,x.f.time);assert.equal(points.length,29);assert.ok(points.every(p=>Object.values(p).every(Number.isFinite)));}
});
test('telegraphs precede independent ship/player grabs, which follow moving targets',()=>{
  const x=fixture();advance(x,2);assert.ok(x.e.arms.some(a=>a.state==='warning'));assert.equal(x.f.krakens.heldPlayer(x.player.id,x.f.time),null);
  for(let i=61;i<181;i++)advance(x,i/30);
  const shipArm=x.e.arms.find(a=>a.state==='holding'&&a.target.kind==='ship'),playerArm=x.e.arms.find(a=>a.state==='carrying'&&a.target?.actorId===x.player.id);
  assert.ok(shipArm);assert.ok(playerArm);const old={...shipArm.tip};x.ship.x+=.2;x.ship.heading+=.1;advance(x,6.01);
  assert.notDeepEqual(shipArm.tip,old);assert.deepEqual(['x','y','z'].map(k=>x.player.krakenMotion[k]),['x','y','z'].map(k=>playerArm.tip[k]));
});
test('carried players leave equipment, cannot walk/fire/reload, and snapshots expose authoritative world motion',()=>{
  const x=fixture();for(let i=1;i<=165;i++)advance(x,i/30);
  const hold=x.f.krakens.heldPlayer(x.player.id,x.f.time);assert.ok(hold);
  const local={...x.player.local};x.player.input={moveX:1,moveY:0,fire:true,reload:true};x.player.inputTime=x.f.time;
  const input=x.f.crewStep(x.player,x.ship,.1);assert.deepEqual(x.player.local,local);assert.equal(input.moveX,0);assert.equal(input.fire,false);assert.equal(input.reload,false);assert.equal(x.player.stationId,null);assert.equal(x.player.krakenMotion.kind,'carried');
  assert.ok(x.f.snapshot().crew.find(a=>a.id===x.player.id).krakenGrab);
});
test('three arm hits release its player into a fall and regrow the linked arm',()=>{
  const x=fixture();for(let i=1;i<=165;i++)advance(x,i/30);
  const hold=x.f.krakens.heldPlayer(x.player.id,x.f.time);assert.ok(hold);for(let i=0;i<3;i++)assert.ok(x.f.hitTentacle(hold.id));
  assert.equal(x.f.krakens.heldPlayer(x.player.id,x.f.time),null);x.f.stepEncounters(0);assert.equal(x.player.krakenMotion.mode,'drop');assert.equal(hold.hp,0);assert.ok(hold.regrowAt>x.f.time);assert.equal(x.e.phase,'revealed');
});
test('carries release into a throw or drop on timeout, death, disconnect, sinking or encounter end',()=>{
  for(const reason of ['timeout','death','disconnect','sink','finish']){
    const x=fixture();for(let i=1;i<=165;i++)advance(x,i/30);const hold=x.f.krakens.heldPlayer(x.player.id,x.f.time);assert.ok(hold);
    if(reason==='timeout')advance(x,hold.holdUntil+.01);

    if(reason==='death'){x.player.dead=true;advance(x,5.6);}
    if(reason==='disconnect'){x.player.disconnected=true;advance(x,5.6);}
    if(reason==='sink'){x.ship.phase='sinking';advance(x,5.6);}
    if(reason==='finish')x.f.finish();
    assert.equal(x.f.krakens.heldPlayer(x.player.id,x.f.time),null,reason);
  }
});
test('ship holds apply bounded opposing loads once per ship and arm shots use the real linked chain',()=>{
  const x=fixture();for(let i=1;i<=165;i++)advance(x,i/30);x.ship.vx=2;const loads=new Map([[x.ship.id,createLoad()]]);x.f.krakens.applyHolds([x.ship],loads,x.f.time);
  assert.ok(loads.get(x.ship.id).x<0);assert.ok(Math.abs(loads.get(x.ship.id).x)<=LINKED_KRAKEN.holdForce);
  const arm=x.e.arms[0],point=linkedArmPoints(x.e,arm,x.f.time)[20];const hit=x.f.krakens.projectileHit({x:point.x-.2,y:point.y,z:point.z},{x:point.x+.2,y:point.y,z:point.z});assert.ok(hit);
});
test('competition targets real crew and ships, while ordinary encounters retain the existing opening',()=>{
  const x=fixture(true);for(let i=1;i<200;i++)advance(x,i/30);assert.ok(x.e.arms.some(a=>a.target?.shipId===x.ship.id));assert.equal(x.f.snapshot().encounters[0].arms.length,8);
  const classic=new FishingExpedition({seed:42,linkedKraken:false});const c=classic.creatures.find(c=>c.speciesId==='sea-kraken')??classic.spawnCreature(speciesById('sea-kraken'));assert.equal(classic.krakens.get(c.id).phase,'hidden');
});

test('real harpoon projectiles damage a gripping linked arm and release its player without creating a cable',()=>{
 const x=fixture();for(let i=1;i<=165;i++)advance(x,i/30);const arm=x.f.krakens.heldPlayer(x.player.id,x.f.time);assert.ok(arm);
 const point=linkedArmPoints(x.e,arm,Math.floor(x.f.time*12)/12).at(-1);
 for(let i=0;i<3;i++){x.f.projectiles.push({id:'test-shot-'+i,kind:'harpoon',weaponId:x.ship.harpoons[0].id,team:x.ship.team,x:point.x-.05,y:point.y,z:point.z,vz:0,vx:1,vy:0,age:0,ttl:1.5});x.f.stepFishingProjectiles(.1);}
 assert.equal(arm.hp,0);assert.equal(x.f.krakens.heldPlayer(x.player.id,x.f.time),null);assert.equal(x.f.cables.length,0);
});
