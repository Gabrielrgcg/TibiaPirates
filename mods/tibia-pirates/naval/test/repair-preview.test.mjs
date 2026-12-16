import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,createCaravelBlueprint} from '../src/simulation.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {repairPreview} from '../src/repair-preview.mjs';
test('green preview restores intact geometry for a broken target and obeys slot, floor, range and claims',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),ship=w.ships[0],actor=w.join('p',{team:ship.team}),c=componentByRole(ship,'port-0','cannon');w.crew=[actor];c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:c.x,y:c.y+2};actor.facing=-Math.PI/2;
 const parts=createCaravelBlueprint(ship),args={state:w,ship,actor,parts,slot:3};const preview=repairPreview(args);assert.ok(preview.sites.some(s=>s.componentId===c.id));assert.ok(preview.pieces.some(p=>p.objectId===c.objectId));assert.equal(c.hp,0);assert.equal(c.destroyed,true);
 for(const change of [{slot:1},{slot:2},{blocked:true},{actor:{...actor,local:{x:0,y:0,z:4},z:4}},{actor:{...actor,local:{x:0,y:20}}},{actor:{...actor,dead:true}}])assert.equal(repairPreview({...args,...change}),null);
 w.crew.push({id:'bot',team:actor.team,repair:{targetId:'repair:'+c.id}});assert.equal(repairPreview(args),null);
 c.hp=c.maxHp;c.destroyed=false;ship.damageRevision++;assert.equal(repairPreview(args),null);
});
