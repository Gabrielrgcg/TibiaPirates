import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('ground and raised deck blocks always precede hull objects, sails and crew at every heading',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch(),actor=world.join('deck-order',{team:'azure'});
 const r=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 const order=[];r.drawDeck=(ship,p)=>order.push({kind:'deck',z:p.z});r.painter.draw=(ctx,kind)=>order.push({kind});r.drawCrew=()=>order.push({kind:'crew'});
 for(const angle of [0,Math.PI/4,Math.PI*3/4,Math.PI*5/4,Math.PI*7/4]){
  world.ships[0].heading=angle;order.length=0;r.update(world.snapshot(),actor.id);r.frame(r.received+200);
  assert.ok(order.some(p=>p.kind==='deck'&&p.z>1));assert.ok(order.some(p=>p.kind.startsWith('mast')||p.kind.startsWith('lateen')));
  const lastDeck=order.findLastIndex(p=>p.kind==='deck'),firstObject=order.findIndex(p=>p.kind!=='deck');assert.ok(lastDeck<firstObject,'a deck covered an object at '+angle);
 }
});

test('hull walls and corners stay behind fittings, crew and surfaced tentacles regardless of depth',async t=>{
 const {hullStructure}=await import('../src/hull-structure.mjs');
 const browser=installCanvas(t),world=new ShipWarsMatch(),actor=world.join('wall-order',{team:'azure'}),hullKinds=new Set(hullStructure(world.ships[0]).map(p=>p.kind));
 const r=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 const order=[];r.drawDeck=()=>{};r.painter.draw=(ctx,kind)=>order.push(kind);r.drawCrew=()=>order.push('crew');
 r.drawWorldEntities=({items})=>items.push({depth:-Infinity,draw:()=>order.push('surfaced-tentacle')});
 for(const angle of [0,Math.PI/4,Math.PI*3/4,Math.PI*5/4,Math.PI*7/4]){
  world.ships[0].heading=angle;order.length=0;r.update(world.snapshot(),actor.id);r.frame(r.received+200);
  const lastWall=order.findLastIndex(kind=>hullKinds.has(kind)),firstObject=order.findIndex(kind=>!hullKinds.has(kind));
  assert.ok(lastWall>=0);assert.ok(lastWall<firstObject,'a hull wall covered an object at '+angle);
 }
});
