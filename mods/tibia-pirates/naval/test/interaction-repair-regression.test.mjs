import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';
import {interactionTarget} from '../src/interaction.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {actionHudState} from '../src/action-hud-state.mjs';

for(const mode of ['naval','fishing','competition'])for(const slot of [1,3])test(mode+` slot ${slot}: E operates a working station beside damaged floor without repairing it`,()=>{
 const world=mode==='naval'?new ShipWarsMatch({bots:false}):mode==='fishing'?new FishingExpedition({bots:false}):new FishingCompetition({crewSize:2});
 const actor=world.join('operator',{team:'azure'});if(mode!=='naval')world.start();world.crew=[actor];const ship=world.ships[0];
 const station=shipObjects(ship).find(o=>o.kind==='harpoon');actor.local={...station.stand};actor.z=station.z;
 ship.deckHoles=[{x:actor.local.x+.7,y:actor.local.y,z:station.z,progress:0}];ship.deckRevision++;ship.damageRevision++;
 const supplies=ship.supplies;
 assert.equal(interactionTarget(actor,ship,world,shipObjects(ship))?.id,station.id,'damage must not steal E targeting');
 assert.equal(interactionTarget(actor,ship,world,shipObjects(ship),`deck:${ship.deckHoles[0].x}:${ship.deckHoles[0].y}`),null,'repair descriptors cannot be explicit E targets either');
 world.input('operator',{interact:true,useHeld:true,itemSlot:slot});world.crewStep(actor,ship,.05);
 assert.equal(actor.stationId,station.id);assert.equal(ship.deckHoles[0].progress,0);assert.equal(ship.supplies,supplies);assert.ok(!actor.repair);
 for(let n=0;n<10;n++){world.input('operator',{useHeld:true,itemSlot:slot});world.crewStep(actor,ship,.05);world.time+=.05;}
 assert.equal(actor.stationId,station.id);assert.equal(ship.deckHoles[0].progress,0);assert.equal(ship.supplies,supplies);
 const snapshot=world.snapshot(),data=actionHudState(snapshot,snapshot.ships[0],snapshot.crew[0],slot);assert.notEqual(data.interaction.title,'Deck breach');assert.doesNotMatch(data.interaction.detail,/hold E to repair/i);
});
test('E cannot heal damaged equipment or forged repair targets; slot 3 still repairs it',()=>{
 const world=new ShipWarsMatch({bots:false}),actor=world.join('p',{team:'azure'}),ship=world.ships[0],part=componentByRole(ship,'port-0','cannon');world.crew=[actor];
 part.hp=0;part.destroyed=true;ship.damageRevision++;actor.local={x:part.x,y:part.y+.65};actor.facing=ship.heading-Math.PI/2;
 const supplies=ship.supplies;
 for(let n=0;n<20;n++){world.input('p',{useHeld:true,interact:n===0,targetId:'repair:'+part.id,itemSlot:1});world.crewStep(actor,ship,.05);world.time+=.05;}
 assert.equal(part.hp,0);assert.equal(ship.supplies,supplies);assert.ok(!actor.repair);
 world.input('p',{itemSlot:3,hammer:true});world.crewStep(actor,ship,.1);assert.ok(part.hp>0);assert.ok(ship.supplies<supplies);
});
test('E still extracts enemy harpoons with slot 3 equipped, suspending the repair swing',()=>{
 const world=new ShipWarsMatch({bots:false}),actor=world.join('p',{team:'azure'}),ship=world.ships[0],station=shipObjects(ship).find(o=>o.kind==='harpoon');world.crew=[actor];actor.local={...station.stand};actor.z=station.z;
 world.tethers=[{id:'embedded',team:'coral',targetId:ship.id,anchor:{...actor.local,z:station.z}}];const supplies=ship.supplies;
 world.input('p',{itemSlot:3,hammer:true,interact:true,useHeld:true,targetId:'embedded'});world.crewStep(actor,ship,.1);
 assert.equal(actor.hammer,null);assert.equal(actor.extraction.progress,.1);assert.equal(ship.supplies,supplies);
 const snapshot=world.snapshot();assert.equal(actionHudState(snapshot,snapshot.ships[0],snapshot.crew[0],3).interaction.status,'Removing harpoon');
});
