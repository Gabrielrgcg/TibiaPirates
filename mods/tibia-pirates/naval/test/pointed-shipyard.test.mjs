import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starterBoat,boatLayout,checkBoat,expandBoat,editBoat,convertBoat,boatStats} from '../src/campaign-shipyard.mjs';
import {validateBlueprint} from '../src/blueprint.mjs';
import {areaExpansionCost,constructionArea} from '../src/ship-construction.mjs';
import {hullGeometry} from '../src/ship-collision.mjs';

test('the campaign bow uses paired diagonal walls and shoulders leading into its beak',()=>{
 for(const length of [7,8,10,15])for(const width of [3,5,7,9]){
  const boat={...starterBoat(width===3?3:5),length,width},layout=boatLayout(boat),hx=(length-1)/2,hy=(width-1)/2,bow=hx-hy;
  const slopes=layout.structures.filter(p=>p.kind==='caravel-slope');
  assert.equal(slopes.length,hy*2,`${length}x${width}: diagonal walls on both sides`);
  for(let n=1;n<=hy;n++)for(const [y,rotation]of [[-hy-1+n,0],[hy+1-n,90]])assert.ok(slopes.some(p=>p.x===bow+n&&p.y===y&&p.rotation===rotation));
  assert.equal(layout.structures.filter(p=>p.kind.includes('shoulder')).length,2);
  assert.ok(layout.structures.filter(p=>p.kind==='caravel-side').every(p=>p.x<bow),'straight side walls stop at the shoulders');
  assert.equal(checkBoat(boat).ready,true,`${length}x${width} stays seaworthy`);
  const geometry=hullGeometry({classId:'custom',layout});assert.equal(geometry.bowTips.length,1);
  assert.ok(geometry.polygons.every(p=>p.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y))));
 }
});
test('generated hull validation rejects missing or misplaced diagonal walls',()=>{
 const boat=starterBoat(),layout=boatLayout(boat),owned=boat.items.map(i=>i.model);
 assert.equal(validateBlueprint(layout,owned,{generatedDimensions:boat,requireBroadsides:false}).ready,true);
 const missing=structuredClone(layout);missing.structures=missing.structures.filter(p=>p.kind!=='caravel-slope');
 assert.equal(validateBlueprint(missing,owned,{generatedDimensions:boat,requireBroadsides:false}).ok,false);
 const wrong=structuredClone(layout),slope=wrong.structures.find(p=>p.kind==='caravel-slope');assert.ok(slope);slope.rotation+=90;
 assert.equal(validateBlueprint(wrong,owned,{generatedDimensions:boat,requireBroadsides:false}).ok,false);
});
test('campaign hulls taper symmetrically with one central bow across all odd widths',()=>{
 for(const width of [3,5,7,9]){
  const b={...starterBoat(),width},deck=boatLayout(b).structures.filter(p=>p.kind==='deck');
  const front=Math.max(...deck.map(p=>p.x));assert.equal(deck.filter(p=>p.x===front).length,1);
  for(const p of deck)assert.ok(deck.some(q=>q.x===p.x&&q.y===-p.y));
  assert.ok(boatLayout(b).structures.some(p=>p.kind==='caravel-bow'));
  assert.equal(boatStats(b).maxHp,Math.round(1200*deck.length/35));
 }
 assert.equal(checkBoat(starterBoat()).ready,true);
 assert.equal(checkBoat(starterBoat(3)).ready,true);
 const b=starterBoat(),grown=expandBoat(b,'width');assert.equal(grown.boat.width,7);
 assert.equal(grown.cost,areaExpansionCost(constructionArea(b.length,b.width),constructionArea(grown.boat.length,grown.boat.width)));
 assert.equal(grown.boat.items[0].placement.y,b.items[0].placement.y);
 assert.equal(checkBoat({...b,width:6}).ok,false);
});
test('mortar purchases count stored items and conversion preserves ownership',()=>{
 const b=editBoat(starterBoat(),{action:'buy',kind:'mortar'},'mortar-1');assert.equal(b.cost,2500);
 assert.throws(()=>editBoat(b.boat,{action:'buy',kind:'mortar'},'mortar-2'),/limit/i);
 const old={...starterBoat(),version:undefined,width:6};
 const converted=convertBoat(old);assert.equal(converted.width,7);assert.equal(converted.version,3);
 assert.deepEqual(converted.items.map(i=>i.id),old.items.map(i=>i.id));assert.equal(old.width,6);
});
