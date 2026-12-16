import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {HAMMER,hammerContacts} from '../src/repair-hammer.mjs';
const fixture=()=>{const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),s=w.ships[0],a=w.join('p',{team:s.team}),c=componentByRole(s,'port-0','cannon');w.crew=[a];c.hp=0;c.destroyed=true;s.damageRevision++;a.local={x:c.x,y:c.y+2};a.facing=-Math.PI/2;return {w,s,a,c};};
const step=(f,n=1,input={})=>{for(let i=0;i<n;i++){f.w.input('p',input);f.w.crewStep(f.a,f.s,.05);f.w.time+=.05;}};
test('equipping never repairs; one click has a finite swing and holding never repeats',()=>{
 const f=fixture(),supplies=f.s.supplies;step(f,1,{utility:true});step(f,20);assert.equal(f.c.hp,0);assert.equal(f.s.supplies,supplies);assert.equal(f.a.hammer,null);
 step(f,40,{hammer:true});assert.ok(Math.abs(f.c.hp-30*HAMMER.period)<1e-7);assert.equal(f.a.hammer,null);const hp=f.c.hp;step(f,20,{hammer:true});assert.equal(f.c.hp,hp);
 step(f);step(f,1,{hammer:true});assert.ok(f.c.hp>hp);
});
test('click survives release before a tick and cannot accelerate swing rate',()=>{
 const f=fixture();f.w.input('p',{hammer:true});f.w.input('p',{});f.w.crewStep(f.a,f.s,.05);assert.ok(f.c.hp>0);const start=f.a.hammer.startedAt;
 for(let i=0;i<4;i++){f.w.input('p',{});step(f,1,{hammer:true});}assert.equal(f.a.hammer.startedAt,start);
});
test('increased reach stays facing, floor and server bounded',()=>{
 const f=fixture(),site={id:'c',x:f.c.x,y:f.c.y,z:.85};assert.equal(hammerContacts(f.a,f.s,[site]).length,1);
 assert.equal(hammerContacts(f.a,f.s,[{...site,y:site.y-5}]).length,0);assert.equal(hammerContacts(f.a,f.s,[{...site,z:4}]).length,0);f.a.facing=Math.PI/2;assert.equal(hammerContacts(f.a,f.s,[site]).length,0);
 step(f,1,{hammer:true,targetId:f.c.id,reach:999});assert.equal(f.c.hp,0);
});
