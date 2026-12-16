import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BodyIndex,BodyMover} from '../src/body-collision.mjs';

const body=(id,x,y=0,z=0,fixed=false)=>({id,point:{x,y,z},radius:.2,height:1.45,fixed,budget:1});
function fixture(rows,constrain=(_b,_from,to)=>to){const index=new BodyIndex();for(const b of rows)index.set(b);const mover=new BodyMover(index,{constrain,commit:(b,p)=>{b.point=p;}});return {index,mover};}
test('players push a chain and stop when its last body reaches a wall',()=>{
 const rows=[body('a',0),body('b',.4),body('c',.8)],{mover}=fixture(rows,(_b,from,to)=>({...to,x:Math.min(to.x,1)}));
 mover.move(rows[0],{x:0,y:0,z:0},{x:.5,y:0,z:0},{validated:true});
 assert.ok(rows[2].point.x>.99);assert.ok(rows[0].point.x<.21);
 for(let i=1;i<rows.length;i++)assert.ok(rows[i].point.x-rows[i-1].point.x>=.4-1e-6);
});
test('fixed NPCs block a fast crossing, preserve tangent motion, and never move',()=>{
 const a=body('a',0),npc=body('npc',1,0,0,true),{mover}=fixture([a,npc]);
 mover.move(a,a.point,{x:3,y:.2,z:-.5},{validated:true});
 assert.deepEqual(npc.point,{x:1,y:0,z:0});assert.ok(a.point.x<1);assert.equal(a.point.z,-.5);
});
test('bodies on distinct vertical levels do not collide',()=>{
 const a=body('a',0),b=body('b',1,0,1.855),{mover}=fixture([a,b]);
 mover.move(a,a.point,{x:2,y:0,z:0},{validated:true});assert.equal(a.point.x,2);assert.equal(b.point.x,1);
});
test('spatial filtering skips distant bodies and updates moved entries',()=>{
 const rows=Array.from({length:512},(_,i)=>body(String(i),i*4)),{index,mover}=fixture(rows);
 mover.move(rows[0],rows[0].point,{x:.1,y:0,z:0},{validated:true});
 assert.ok(index.checks<10,`${index.checks} checks for 512 bodies`);
 assert.ok(index.query({x:0,y:0,z:0},{x:1,y:0,z:0},.2).includes(rows[0]));
 index.remove('0');assert.equal(index.query({x:0,y:0,z:0},{x:1,y:0,z:0},.2).length,0);
});
test('dead bodies and constrained ledges do not become pushable obstacles',()=>{
 const a=body('a',0),b=body('b',.4),dead=body('dead',.1);dead.entity={hp:0};
 const {mover}=fixture([a,b,dead],(_b,from,to)=>to.x>.45?from:to);
 mover.move(a,a.point,{x:.5,y:0,z:0},{validated:true});assert.ok(b.point.x<=.45);assert.ok(a.point.x<=.05);assert.equal(dead.point.x,.1);
});
