import test from 'node:test';
import assert from 'node:assert/strict';
import {testWorld} from './helpers/world.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';

test('held movement climbs a ladder and logging back in preserves the rung',t=>{
 const fixture=testWorld(),{world,a}=fixture;t.after(fixture.close);
 const ladder=['passage:600:600:7',600.5,600.5,1.205,7,600.5,601.5,3.06,6,'ladder',0];
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:1296,height:990,size:32,chunks:[[18,18,0,1]],passages:[ladder]});
 geometry.install('18:18',{surfaces:[[600,598,1,3,1.205,0,0,0,0,7],[600,601,1,3,3.06,0,0,0,0,6]],solids:[],doors:[]});
 world.land=new LandWorld(geometry);world.place(a,{x:600.5,y:600.3,z:1.205});
 let sequence=0;
 function walk(actor,y,n){for(let i=0;i<n;i++){world.input(actor.id,{moveY:y},++sequence);world.step(1/30);}}
 walk(a,1,9);assert(a.moving);assert.match(a.terrainSupport,/^ladder:/);
 const before=world.point(a);world.leave(a.id);
 const back=world.join('owner',a.id);assert.deepEqual(world.point(back),before);assert.equal(back.terrainSupport,a.terrainSupport);
 walk(back,1,28);assert.equal(back.groundSurface.floor,6);
 walk(back,-1,43);assert.equal(back.groundSurface.floor,7);assert.equal(world.point(back).z,1.205);
});

test('a covered ladder accepts either north-south approach and releases onto a one-way landing',()=>{
 const ladder=['passage:5:5:8',5.5,5.5,-.65,8,5.5,4.5,1.205,7,'ladder',0];
 const down=['passage:5:5:7',5.5,5.5,1.205,7,5.5,5.5,-.65,8,'descend',0];
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],grates:[[5,5,7]],holes:[[5,5,7]],passages:[ladder,down]});
 g.install('0:0',{surfaces:[[4,4,3,3,-.65,0,0,0,0,8],[4,4,3,3,1.205,0,0,0,0,7]],solids:[],doors:[]});
 assert.deepEqual(g.index.passages,[ladder]);assert(!g.holes.has('5:5:7'));
 const world=new LandWorld(g);
 for(const sign of [-1,1]){
  let p={x:5.5,y:5.5-sign*.1,z:-.65,floor:8},support;
  for(let i=0;i<32;i++){
   const step=world.ladderMove(p,{x:0,y:sign},.1,1,support?.id);
   assert(step);p=step.point;support=step.support;if(p.floor===7&&!support.id.startsWith('ladder:'))break;
  }
  assert.equal(p.floor,7);assert.equal(p.y,4.5);
  assert.equal(world.ladderMove(p,{x:0,y:1},.1,1,support.id),null);
 }
});

test('a ladder with an offset grate landing also refuses descent from that grate',()=>{
 const ladder=['passage:5:5:8',5.5,5.5,-.65,8,6.5,5.5,1.205,7,'ladder',0];
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],grates:[[6,5,7]],passages:[ladder]});
 g.install('0:0',{surfaces:[[4,4,4,4,-.65,0,0,0,0,8],[4,4,4,4,1.205,0,0,0,0,7]],solids:[],doors:[]});
 const world=new LandWorld(g);
 for(const sign of [-1,1]){
  let p={x:5.5,y:5.5-sign*.1,z:-.65,floor:8},id;
  for(let i=0;i<40;i++){
   const step=world.ladderMove(p,{x:0,y:sign},.1,1,id);assert(step);p=step.point;id=step.support.id;
   if(!id.startsWith('ladder:'))break;
  }
  assert.equal(p.x,6.5);assert.equal(p.floor,7);
  assert.equal(world.ladderMove(p,{x:-1,y:0},.1,1,id),null);
 }
});
