import {test} from 'node:test';
import assert from 'node:assert/strict';
import {constructionHull} from '../src/ship-construction.mjs';
import {constructionPieceVisible,constructionCrewVisible,constructionPointVisible,shipPieceLayer,shipPieceUpperSlice} from '../src/construction-view.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';

const fixture=()=>{const {structures,construction}=constructionHull(14,7,'raised');return {id:'azure',team:'azure',x:100,y:100,heading:0,layout:{version:2,structures,construction,fittings:[]},deckHoles:[]};};
test('lower fittings draw below upper floors even when their base is outside the roof footprint',()=>{
 const ship=fixture(),floor={kind:'deck',deck:1,z:4};
 for(const kind of ['boat-steering-wheel','pirate-heavy-mortar','construction-rudder-large','cannon-small','anchor-rope-windlass']){
  const part={kind,x:3.75,y:1,z:.85};
  assert.ok(shipPieceLayer(part,ship)<shipPieceLayer(floor,ship),kind+' must be occluded by the upper deck');
  assert.ok(shipPieceLayer({...part,z:4},ship)>shipPieceLayer(floor,ship),kind+' installed upstairs stays above its deck');
 }
 assert.equal(shipPieceLayer({kind:'boat-steering-wheel',z:.85},{layout:{version:2}}),0,'open and legacy ships retain ordinary sorting');
 assert.equal(shipPieceLayer({kind:'lateen-tall',z:.85},ship),shipPieceLayer({kind:'boat-steering-wheel',z:.85},ship),'mast bases stay below the slab');
 assert.equal(shipPieceUpperSlice({kind:'lateen-tall',z:.85},ship,{options:{scale:1}}),100.8);
 assert.equal(shipPieceUpperSlice({kind:'lateen-tall',z:4},ship),null);
 assert.equal(shipPieceUpperSlice({kind:'lateen-tall',z:.85},{layout:{version:2}}),null);
 const legacy={layout:{version:2}},raised=shipPieceLayer({kind:'deck',z:1.85},legacy);
 assert.ok(raised>shipPieceLayer({kind:'deck',z:.85},legacy),'legacy quarterdeck remains above its main floor');
 assert.ok(raised<shipPieceLayer({kind:'caravel-side',structural:true},legacy));
});
test('P45 aim picking omits cut-away roofs and uses the actual deck slab height',()=>{
 const ship=fixture();ship.phase='sailing';ship.heave=1;
 const viewer={id:'viewer',team:'azure',local:{z:.85}},parts=ship.layout.structures.filter(p=>p.kind==='deck');
 const view={viewShips:[ship],viewState:{crew:[viewer]},selected:viewer.id,assemblyFor:()=>({parts}),painter:{models:new Map()}};
 ShipWarsRenderer.prototype.prepareAimTargets.call(view);
 assert.ok(view.aimTargets.length>0);assert.ok(view.aimTargets.every(t=>t.piece.deck===0));
 assert.ok(view.aimTargets.every(t=>Math.abs(t.low-(t.piece.z-t.piece.thickness+1))<1e-9));
});
test('lower-deck health and progress overlays paint before the roof while upper labels stay deferred',()=>{
 const ship=fixture(),view={worldOverlays:[]},calls=[];
 ShipWarsRenderer.prototype.drawOverlay.call(view,()=>{assert.equal(view.worldOverlays,null,'nested progress drawing must also be immediate');calls.push('lower');},ship,.85);
 assert.deepEqual(calls,['lower']);assert.deepEqual(view.worldOverlays,[]);
 ShipWarsRenderer.prototype.drawOverlay.call(view,()=>calls.push('upper'),ship,4);
 assert.deepEqual(calls,['lower']);assert.equal(view.worldOverlays.length,1);view.worldOverlays[0]();assert.deepEqual(calls,['lower','upper']);
});
test('airborne crew picking follows the same world position as the visible sprite',()=>{
 const actor={id:'air',team:'coral',local:{x:0,y:0},z:6,flight:{x:104,y:100,z:6},worldPosition:{x:104,y:100,z:6}},player={id:'viewer',team:'azure',itemSlot:1};
 const view={viewState:{crew:[actor]},viewShips:[{id:'coral',team:'coral',x:500,y:500,heading:0}],crewPosition:a=>a.worldPosition};
 const p=ShipWarsRenderer.prototype.aimCrew.call(view,{origin:{x:100,y:100,z:6.55},direction:{x:1,y:0,z:0}},{x:200,y:100,z:6.55},player);
 assert.ok(p.x<105,'pick the airborne sprite instead of the old home-deck location');
});
test('markers and picking respect projected roof overlap, open centre, cutaway and real holes',()=>{
 const ship=fixture(),upper={team:'azure',local:{x:5.5,y:0,z:4}},point={x:103.75,y:101,z:1.6};
 assert.equal(constructionPointVisible(point,ship,upper),false,'a base outside the roof can still project behind it');
 assert.equal(constructionPointVisible({...point,x:100,y:100},ship,upper),true);
 assert.equal(constructionPointVisible({...point,z:4.1},ship,upper),true);
 assert.equal(constructionPointVisible(point,ship,{team:'azure',local:{z:.85}}),true);
 ship.deckHoles.push({x:4.5,y:0,z:4});assert.equal(constructionPointVisible(point,ship,upper),true);
 ship.deckHoles[0].z=.85;assert.equal(constructionPointVisible(point,ship,upper),false);
});
test('a real upper-floor breach exposes lower fittings and crew while an intact roof blocks them',()=>{
 const ship=fixture(),viewer={team:'azure',local:{x:5.5,y:0,z:4}},part={kind:'boat-steering-wheel',x:5.5,y:0,z:.85},actor={team:'azure',local:{x:5.5,y:0,z:.85}};
 assert.equal(constructionPieceVisible(part,ship,viewer),false);assert.equal(constructionCrewVisible(actor,ship,viewer),false);
 ship.deckHoles.push({x:5.5,y:0,z:4});ship.deckRevision=1;
 assert.equal(constructionPieceVisible(part,ship,viewer),true);assert.equal(constructionCrewVisible(actor,ship,viewer),true);
 ship.deckHoles[0].z=.85;assert.equal(constructionPieceVisible(part,ship,viewer),false,'a hole in the lower deck does not remove the roof');
});
