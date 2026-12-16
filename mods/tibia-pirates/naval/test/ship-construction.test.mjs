import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SHIP_LIMITS,DECK_LEVELS,constructionHull,constructionArea,areaExpansionCost,sailTierAllowed} from '../src/ship-construction.mjs';

test('large hull limits and safe, order-independent exponential area prices',()=>{
 assert.deepEqual(SHIP_LIMITS,{length:29,width:11});
 assert.equal(areaExpansionCost(29,29),0);
 assert.equal(areaExpansionCost(29,30),100);
 assert.equal(areaExpansionCost(54,55),200);
 assert.equal(areaExpansionCost(29,80),areaExpansionCost(29,45)+areaExpansionCost(45,80));
 assert.ok(Math.abs(areaExpansionCost(54,55)/areaExpansionCost(29,30)-2)<.03);
 assert.throws(()=>areaExpansionCost(50,49));
 assert.ok(Number.isSafeInteger(areaExpansionCost(29,600)));
});
test('upper slabs leave three metres of clear space and include a reachable stair opening',()=>{
 const hull=constructionHull(15,7,'two-deck');
 const lower=hull.structures.filter(p=>p.kind==='deck'&&p.deck===0),upper=hull.structures.filter(p=>p.kind==='deck'&&p.deck===1);
 assert.ok(lower.length>0&&upper.length>0);
 assert.equal(DECK_LEVELS[1]-.15-DECK_LEVELS[0],3);
 assert.ok(upper.every(p=>p.z===DECK_LEVELS[1]&&p.thickness===.15));
 assert.equal(hull.construction.stairs.length,1);
 const stair=hull.construction.stairs[0];assert.ok(!upper.some(p=>Math.abs(p.x-stair.x)<1.2&&Math.abs(p.y-stair.y)<.45));
 assert.ok(hull.structures.some(p=>p.kind==='construction-hull-gunport-open'));
 assert.equal(constructionArea(15,7,'two-deck'),182.5);
});
test('raised bow and stern decks have two stair flights and no enclosed solid block below them',()=>{
 const hull=constructionHull(11,5,'raised');
 assert.equal(hull.construction.stairs.length,2);
 assert.ok(hull.structures.some(p=>p.kind==='deck'&&p.deck===1&&p.x<0));
 assert.ok(hull.structures.some(p=>p.kind==='deck'&&p.deck===1&&p.x>0));
 assert.ok(!hull.structures.some(p=>p.kind==='deck'&&p.deck===1&&Math.abs(p.x)<1));
 assert.throws(()=>constructionHull(7,3,'two-deck'));
});
test('caravel and large sails are gated by hull size',()=>{
 assert.equal(sailTierAllowed({length:7,width:5},2),false);
 assert.equal(sailTierAllowed({length:11,width:5},2),true);
 assert.equal(sailTierAllowed({length:15,width:7},3),false);
 assert.equal(sailTierAllowed({length:19,width:7},3),true);
});
