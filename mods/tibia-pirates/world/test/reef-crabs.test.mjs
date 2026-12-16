import test from 'node:test';
import assert from 'node:assert/strict';
import {ReefCrabHabitat,reefCrabSpawn,reefCrabFooting,scuttle} from '../reef-crabs.mjs';

test('reef crabs require submerged surface shore within reach of a mapped bank',()=>{
 let support={shore:true,floor:7,z:-.45};
 const banks={length:1,metadata:[7,919],bounds:()=>[15,15,1,1,-.6,.4]};
 const land={geometry:{get:()=>({banks})},support:()=>support,clearance:()=>true};
 const spawn=reefCrabSpawn(land,'0:0',.15);
 assert.equal(spawn.type,'scarlet-reef-crab');assert.equal(spawn.floor,7);assert.equal(spawn.z,-.45);
 for(const invalid of [{...support,z:.2},{...support,z:-2},{...support,floor:8},{...support,shore:false}]){
  support=invalid;assert.equal(reefCrabSpawn(land,'0:0',.15),null);
 }
 support={shore:true,floor:7,z:-.45};
 land.clearance=()=>false;assert.equal(reefCrabFooting(land,spawn,.15),null);
 land.clearance=()=>true;banks.metadata[0]=8;assert.equal(reefCrabSpawn(land,'0:0',.15),null);
});

test('countdown habitat probes yield and a live arrival still resolves the exact spawn',()=>{
 const banks={length:2,metadata:[7,1,7,1],bounds:i=>[8+i*8,8,1,1,-.5,.4]};
 const geometry={get:()=>({banks}),oceanProfile:{},descriptors:new Map([['0:0',true]]),currentPlacements:()=>null};
 let calls=0;
 const land={geometry,support:p=>{calls++;return p.x>14?{shore:true,floor:7,z:-.45}:null;},clearance:()=>true};
 const world={land,environment:{effects:{seaLevel:0}}},habitat=new ReefCrabHabitat(),work={};
 assert.equal(habitat.prepare(world,'0:0',work),undefined);
 assert.ok(calls>0&&calls<6);
 const nearby=new Map();habitat.nearby(world,{x:16,y:8},nearby);
 assert.deepEqual(nearby.get('reef-crab:0:0'),reefCrabSpawn(land,'0:0',0));
 const before=calls;
 assert.equal(habitat.prepare(world,'0:0',work),nearby.get('reef-crab:0:0'));
 assert.equal(calls,before);
});

test('a crab walks along the seabed, pauses, and stays put at a deep edge',()=>{
 const spawn={x:10,y:10,z:-.4,floor:7},crab={...spawn,spawn,heading:0};
 let bed=-.4;
 const world={time:0,random:()=>0,environment:{effects:{seaLevel:0}},
  land:{support:()=>({z:bed,floor:7,shore:true}),clearance:()=>true,ray:()=>null},
  bodies:{resolve:(m,from,to)=>Object.assign(m,to)}};
 for(let i=0;i<8;i++){world.time=i*.2;scuttle(world,crab,.2);assert.equal(crab.moving,true);}
 assert.ok(crab.x>spawn.x+1);assert.equal(crab.z,bed);
 const x=crab.x;world.time=2;scuttle(world,crab,.2);assert.equal(crab.moving,false);assert.equal(crab.x,x);
 bed=-2;world.time=6;scuttle(world,crab,.2);assert.equal(crab.moving,false);assert.equal(crab.x,x);
});
