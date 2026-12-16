import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starterBoat,expandBoat,editBoat,boatLayout,checkBoat,boatStats} from '../src/campaign-shipyard.mjs';
import {DECK_LEVELS,constructionArea} from '../src/ship-construction.mjs';
import {deckContains,deckElevation,deckFaces,deckHeightIndex} from '../src/deck-geometry.mjs';
import {moveOnDeck} from '../src/crew-movement.mjs';
import {planDeckPath} from '../src/navigation.mjs';
import {canReachObject} from '../src/interaction.mjs';

function grown(length=15,width=7){let boat=starterBoat();while(boat.length<length)boat=expandBoat(boat,'length').boat;while(boat.width<width)boat=expandBoat(boat,'width').boat;return boat;}
test('expansion reaches 29x11 with exponentially increasing quotes and no coordinate loss',()=>{
 let boat=starterBoat(),first=expandBoat(boat,'length');assert.ok(first.cost>500);
 while(boat.length<29)boat=expandBoat(boat,'length').boat;
 while(boat.width<11)boat=expandBoat(boat,'width').boat;
 assert.equal(boat.length,29);assert.equal(boat.width,11);assert.ok(checkBoat(boat).ready);
 assert.throws(()=>expandBoat(boat,'length'));assert.throws(()=>expandBoat(boat,'width'));
});
test('buying upper decks preserves equipment, charges area, and validates each fitting level',()=>{
 const original=grown(),{boat,cost}=editBoat(original,{action:'deck',mode:'two-deck'});
 assert.ok(cost>0);assert.deepEqual(boat.items,original.items);assert.ok(checkBoat(boat).ready);
 const moved=editBoat(boat,{action:'place',itemId:'helm',placement:{x:-6,y:0,rotation:0,deck:1}}).boat;
 assert.equal(boatLayout(moved).fittings.find(f=>f.id==='helm').deck,1);
 assert.ok(checkBoat(moved).ready);assert.throws(()=>editBoat(original,{action:'place',itemId:'helm',placement:{x:-5,y:0,rotation:0,deck:1}}));
 assert.ok(boatStats(boat).mass>boatStats(original).mass);
 assert.equal(constructionArea(15,7,'two-deck'),182.5);
});
test('large rigs are owned upgrades and actual propulsion uses their larger cloth area',()=>{
 assert.throws(()=>editBoat(starterBoat(),{action:'model',itemId:'rigging',model:'construction-lateen-large-open'}));
 const base=grown(19,7),upgrade=editBoat(base,{action:'model',itemId:'rigging',model:'construction-lateen-large-open'});
 assert.equal(upgrade.cost,2500);assert.equal(boatStats(upgrade.boat).sailArea,36);
 assert.equal(editBoat(upgrade.boat,{action:'model',itemId:'rigging',model:'construction-lateen-large-open'}).cost,0);
});
test('crew walk up and down continuous stairs without changing floors through the ceiling',()=>{
 const boat=editBoat(grown(),{action:'deck',mode:'two-deck'}).boat,layout=boatLayout(boat),ship={classId:'custom',layout};
 const stair=layout.construction.stairs[0];let point={x:stair.x-stair.run/2-.2,y:stair.y,z:DECK_LEVELS[0]};
 for(let i=0;i<150;i++)point=moveOnDeck(point,[],1,0,1/120,false,undefined,ship).local;
 assert.ok(point.z>DECK_LEVELS[1]-.1);assert.ok(deckContains(point,ship));
 for(let i=0;i<150;i++)point=moveOnDeck(point,[],-1,0,1/120,false,undefined,ship).local;
 assert.equal(point.z,DECK_LEVELS[0]);
 assert.equal(deckElevation({x:0,y:1,z:DECK_LEVELS[0]},ship),DECK_LEVELS[0]);
 assert.equal(canReachObject({local:{x:0,y:1,z:DECK_LEVELS[0]}},{x:0,y:1,z:DECK_LEVELS[1],kind:'helm',stand:{x:0,y:1}},ship),false);
 const path=planDeckPath({x:0,y:1,z:DECK_LEVELS[0]},{x:1,y:1,z:DECK_LEVELS[1]},[],ship);
 assert.ok(path.some(p=>p.rampId||p.z>DECK_LEVELS[0]&&p.z<DECK_LEVELS[1]));
});
test('upper floor geometry is a slab, with no solid block filling the cannon deck',()=>{
 const layout=boatLayout(editBoat(grown(),{action:'deck',mode:'two-deck'}).boat),part=layout.structures.find(p=>p.kind==='deck'&&p.deck===1);
 const faces=deckFaces(part,layout.structures,0,deckHeightIndex(layout.structures));
 for(const face of faces.filter(f=>f.kind==='side'))assert.ok(face.points.every(p=>p.z>=DECK_LEVELS[1]-.15-1e-8));
});

test('diagonal movement slides along stair sides instead of getting caught mid-flight',()=>{
 const layout=boatLayout(editBoat(grown(),{action:'deck',mode:'two-deck'}).boat),ship={classId:'custom',layout},stair=layout.construction.stairs[0];
 let point={x:stair.x-stair.run/2-.1,y:stair.y,z:.85};
 for(let i=0;i<220;i++)point=moveOnDeck(point,[],1,.5,1/120,false,undefined,ship).local;
 assert.equal(point.z,4);assert.ok(deckContains(point,ship));
});
