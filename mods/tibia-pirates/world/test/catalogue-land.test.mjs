import test from 'node:test';import assert from 'node:assert/strict';
import {loadCatalogueLand} from '../scripts/build-data.mjs';
import {LandGeometry,registerLand} from '../../naval/src/land-world.mjs';
import {EMPTY_PLACEMENTS} from '../../fishing/src/world-placements.mjs';

test('catalogue terrain anchors use immutable export geometry without live GOD offsets',()=>{
 const live={...EMPTY_PLACEMENTS,entries:{'tile:919':[0,0,-.1]}},profile={},g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,authoredModels:[919],chunks:[[0,0,0,1]]});
 try{g.install('0:0',{surfaces:[[0,0,1,1,1.205,0,0,0,0,7]],solids:[[0,0,1,1,1.205,1.4,0,'terrain:7:919']],doors:[]});registerLand(profile,g);
 const land=loadCatalogueLand('fixture',options=>{g.placementSource=options.placementSource??(()=>live);return {profile};});
 assert.equal(land.floorPoint({x:.5,y:.5,z:1.205},7).z,1.4,'Live GOD offsets must not change compiled native item anchors');assert.deepEqual(g.currentPlacements(),EMPTY_PLACEMENTS);
 }finally{g.clear();}
});
