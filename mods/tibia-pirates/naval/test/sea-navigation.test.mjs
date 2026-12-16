import test from 'node:test';
import assert from 'node:assert/strict';
import {seaCourse} from '../src/sea-navigation.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';

test('supporting helmsman follows open water directly and finds a route around a 50m berg',()=>{
  const ship=new ShipWarsMatch({bots:false}).ships[0];Object.assign(ship,{x:56,y:96,heading:0});
  const target={x:300,y:96},map={width:768,height:192};
  assert.deepEqual(seaCourse(ship,target,[],map),{turn:0,brake:false});
  const course=seaCourse(ship,target,[{x:130,y:96,radius:28}],map);
  assert.equal(course.brake,false);assert.ok(Math.abs(course.turn)>.1);
});

test('unreachable water stops the automatic helm instead of commanding a collision',()=>{
  const ship=new ShipWarsMatch({bots:false}).ships[0];Object.assign(ship,{x:56,y:96,heading:0});
  const course=seaCourse(ship,{x:300,y:96},[{x:180,y:96,radius:100}],{width:768,height:192});
  assert.equal(course.brake,true);
});
