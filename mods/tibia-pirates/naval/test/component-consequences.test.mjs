import {repairSites} from '../src/repair-targets.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects,TUNING,localToWorld} from '../src/simulation.mjs';
import {componentByRole,componentOperational,componentCentre} from '../src/component-damage.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';

function fixture(){
  const layout=defaultLayout('galleon');layout.fittings.push({id:'lookout',model:'lookout-mast',x:0,y:0,rotation:0});
  layout.fittings.find(f=>f.id==='port-0').model='cannon-piercing';
  const game=new ShipWarsMatch({bots:false,shipLoadouts:{azure:layout},oceanEffects:{waves:[],vortex:null}}),ship=game.ships[0];
  game.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
  return{game,ship,breakPart(id,role){const c=componentByRole(ship,id,role);assert.ok(c,`${id}:${role}`);game.damageComponent(ship,c.id,c.maxHp,'coral');return c;}};
}

test('targeted rebuild leaves supported children and hull for separate repairs',()=>{
  const{game,ship,breakPart}=fixture();breakPart('rigging','mast');ship.hp-=100;
  const before=ship.supplies;game.repairShip(ship,12,{heroId:'corsair'},repairSites(ship).find(t=>t.componentId==='rigging:mast'));
  assert.equal(componentByRole(ship,'rigging','mast').destroyed,false);
  assert.equal(componentByRole(ship,'rigging','sail').destroyed,true);
  assert.equal(componentByRole(ship,'rigging','rigging').destroyed,true);
  assert.equal(ship.hp,ship.maxHp-100);assert.ok(Math.abs(ship.supplies-(before-30))<1e-7);
});

test('wheel damage retains control until destruction then releases operator and throttle',()=>{
  const{game,ship,breakPart}=fixture(),actor=game.join('helm',{team:'azure'}),wheel=componentByRole(ship,'helm','helm');
  const object=shipObjects(ship).find(o=>o.id==='helm');actor.local={...object.stand};assert.equal(game.interact('helm','helm'),true);ship.throttle=.7;
  game.damageComponent(ship,wheel.id,90,'coral');assert.equal(actor.stationId,'helm');assert.equal(ship.throttle,.7);
  breakPart('helm','helm');assert.equal(actor.stationId,null);assert.equal(ship.throttle,0);assert.equal(game.interact('helm','helm'),false);
});

test('sail or rigging destruction removes only that wind surface; rowlock destroys its oar',()=>{
  for(const role of ['sail','rigging']){
    const{ship,breakPart}=fixture(),sail=ship.sails[0],other=ship.sails[1],deployment=other.deployment;
    breakPart(sail.id,role);assert.equal(sail.deployment,0);assert.equal(other.deployment,deployment);
  }
  const{game,ship,breakPart}=fixture(),oar=shipObjects(ship).find(o=>o.kind==='oar'),actor=game.join('rower',{team:'azure'});
  actor.local={...oar.stand};assert.equal(game.interact('rower',oar.id),true);
  breakPart(oar.id,'rowlock');assert.equal(actor.stationId,null);assert.equal(componentOperational(ship,oar.id,'oar'),false);
  game.step(.03);assert.equal(ship.oars.find(o=>o.id===oar.id).force,0);
});

test('ladder blocks new climbing but allows emergency descent; support releases onto deck',()=>{
  const{game,ship,breakPart}=fixture(),actor=game.join('lookout',{team:'azure'}),object=shipObjects(ship).find(o=>o.id==='lookout');
  actor.local={...object.stand};assert.equal(game.interact('lookout','lookout'),true);assert.ok(actor.lookout);
  breakPart('lookout','ladder');assert.equal(actor.stationId,'lookout');assert.equal(game.interact('lookout'),true);
  assert.equal(actor.lookout.phase,'descending');game.crewStep(actor,ship,1);game.time+=1;game.crewStep(actor,ship,1);
  assert.equal(game.interact('lookout','lookout'),false);
  const other=fixture(),watch=other.game.join('watch',{team:'azure'}),nest=shipObjects(other.ship).find(o=>o.id==='lookout');
  watch.local={...nest.stand};other.game.interact('watch','lookout');const hp=watch.hp;
  other.breakPart('lookout','support');assert.equal(watch.stationId,null);assert.equal(watch.lookout,null);assert.equal(watch.hp,hp);assert.equal(watch.dead,false);
  assert.equal(componentByRole(other.ship,'lookout','platform').destroyed,true);
});

test('harpoon destruction detaches active tether and forbids firing and reloading',()=>{
  const{game,ship,breakPart}=fixture(),gun=ship.harpoons[0],actor=game.join('harpoon',{team:'azure'}),object=shipObjects(ship).find(o=>o.id===gun.id);
  actor.local={...object.stand};game.interact('harpoon',gun.id);
  game.tethers.push({id:'test-line',team:ship.team,weaponId:gun.id,targetId:game.ships[1].id,anchor:{x:0,y:0},length:20});
  breakPart(gun.id,'harpoon');assert.equal(game.tethers.length,0);assert.equal(actor.stationId,null);
  actor.stationId=gun.id;assert.equal(game.fireHarpoon(ship,gun,actor),false);assert.equal(game.beginReload(ship,actor),false);
});

test('broken rebuilds stay disabled through interruption and restore only at full health',()=>{
  const{game,ship,breakPart}=fixture(),c=breakPart('rudder','rudder'),supplies=ship.supplies;
  game.repairShip(ship,2,{heroId:'corsair'},repairSites(ship).find(t=>t.componentId===c.id));assert.equal(c.hp,60);assert.equal(c.destroyed,true);
  game.time+=5;assert.equal(c.hp,60);game.repairShip(ship,4,{heroId:'corsair'},repairSites(ship).find(t=>t.componentId===c.id));assert.equal(c.hp,180);assert.equal(c.destroyed,false);
  assert.ok(Math.abs(ship.supplies-(supplies-20))<1e-7);
});

test('snapshot reconnect and sinking keep damage; redeploy restores the frozen cannon type',()=>{
  const{game,ship,breakPart}=fixture();breakPart('port-0','cannon');
  assert.equal(game.snapshot().ships[0].components.find(c=>c.id==='port-0:cannon').destroyed,true);
  game.damage(ship,ship.maxHp,'coral');assert.equal(ship.phase,'sinking');assert.equal(componentByRole(ship,'port-0','cannon').destroyed,true);
  game.stepSinking(ship,TUNING.respawnSeconds);assert.equal(ship.phase,'sailing');assert.ok(ship.components.every(c=>c.hp===c.maxHp&&!c.destroyed));
  assert.equal(ship.cannons.find(c=>c.id==='port-0').shotType,'piercing');
});

test('broken steering preserves actual rowing, anchor and harpoon turning loads',()=>{
  for(const source of ['oar','anchor','harpoon']){
    const{game,ship,breakPart}=fixture();ship.heading=0;ship.throttle=0;ship.turnRate=0;ship.sails.forEach(s=>s.deployment=0);breakPart('rudder','rudder');
    if(source==='oar'){
      const o=shipObjects(ship).find(o=>o.kind==='oar'),actor=game.join('rower',{team:'azure'});actor.local={...o.stand};game.interact('rower',o.id);game.input('rower',{row:true});
    }else if(source==='anchor'){
      const o=ship.fittings.anchors[0],ref={shipId:ship.id,partId:o.id};game.anchors.activate(ref);const anchor=game.anchors.get(ref);
      anchor.phase='holding';anchor.ground={x:Math.floor(ship.x),y:Math.floor(ship.y),z:-32};anchor.length=3.8;anchor.position={...anchor.position,x:anchor.position.x+4};
    }else{
      const target=game.ships[1];target.x=ship.x+30;target.y=ship.y+15;
      game.tethers.push({id:'turning-line',team:ship.team,weaponId:ship.harpoons[0].id,targetId:target.id,anchor:{x:0,y:0},length:8});
    }
    game.step(.03);assert.ok(Math.abs(ship.turnRate)>1e-8,source+' still produces torque');
  }
});

test('explosive component damage has exact linear falloff and destroyed wall gaps take no hull hit',()=>{
  const{game,ship}=fixture(),chest=componentByRole(ship,'port-0','cannon'),centre=localToWorld(ship,componentCentre(ship,chest));
  game.cannonExplosion({x:centre.x+1.8,y:centre.y,z:chest.z+(chest.minZ+chest.maxZ)/2},'coral');assert.ok(Math.abs(chest.hp-(chest.maxHp-45))<1e-7);
  for(const c of ship.components)if(c.role==='hull')game.damageComponent(ship,c.id,c.maxHp,'coral');
  game.projectiles.push({ z:1.1, vz:0,id:'gap',kind:'cannon',shotType:'piercing',team:'coral',...localToWorld(ship,{x:0,y:-7}),vx:-Math.sin(ship.heading)*100,vy:Math.cos(ship.heading)*100,age:0,ttl:2.65});
  for(let n=0;n<5;n++)game.step(.03);assert.equal(ship.hp,ship.maxHp);
});
