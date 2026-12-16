import test from 'node:test';
import assert from 'node:assert/strict';
import {deckContains} from '../src/deck-geometry.mjs';
import {shipClass} from '../src/ship-classes.mjs';

test('repeated large-hull navigation probes do not rescan the whole structural layout',()=>{
  let reads=0;const structures=[];
  for(let x=-14;x<=14;x++)for(let y=-5;y<=5;y++)structures.push({kind:'deck',get x(){reads++;return x;},get y(){reads++;return y;}});
  const ship={classId:'custom',layout:{version:2,structures},hardwareRevision:1};
  for(let i=0;i<1000;i++){assert.equal(deckContains({x:10.2,y:3.2},ship),true);assert.equal(shipClass(ship).length,29);}
  assert.ok(reads<20000,`${reads} tile-coordinate reads for 1000 probes`);
});

test('deck indexing preserves fractional cells and inclusive seams exactly',()=>{
  const structures=[{kind:'deck',x:-.25,y:.25},{kind:'deck',x:.75,y:.25},{kind:'deck',x:3.2,y:-2.7}],ship={classId:'custom',layout:{version:2,structures}};
  for(let x=-1;x<4;x+=.125)for(let y=-4;y<2;y+=.125){
    const expected=structures.some(p=>Math.abs(x-p.x)<=.5&&Math.abs(y-p.y)<=.5);
    assert.equal(deckContains({x,y},ship),expected,`${x},${y}`);
  }
});

test('deck dimensions and occupancy follow refits, structural edits and live holes',()=>{
  const ship={classId:'custom',hardwareRevision:0,layout:{version:2,structures:[{kind:'deck',x:0,y:0}]}};
  assert.equal(deckContains({x:0,y:0},ship),true);assert.equal(shipClass(ship).length,1);
  ship.layout.structures.push({kind:'deck',x:12,y:0});assert.equal(deckContains({x:12,y:0},ship),true);assert.equal(shipClass(ship).length,25);
  ship.layout.structures[1].x=14;ship.hardwareRevision++;assert.equal(deckContains({x:12,y:0},ship),false);assert.equal(shipClass(ship).length,29);
  ship.deckHoles=[{x:0,y:0}];assert.equal(deckContains({x:0,y:0},ship),false);ship.deckHoles=[];assert.equal(deckContains({x:0,y:0},ship),true);
  ship.layout.structures=[{kind:'deck',x:3,y:0}];assert.equal(deckContains({x:0,y:0},ship),false);assert.equal(shipClass(ship).length,7);
});
