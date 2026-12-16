import test from 'node:test';
import assert from 'node:assert/strict';
import {RIGGED_OUTFITS} from '../src/outfit-catalog.mjs';
import {localOutfitPath} from '../src/outfit-assets.mjs';
import {actorAppearance} from '../src/hero-appearance.mjs';
import {playerGeometry} from '../scripts/import-standard-player.mjs';

test('supplied low-poly looks use their native outfit IDs without replacing female looks or earned heroes',()=>{
 assert.deepEqual(Object.keys(RIGGED_OUTFITS).map(Number),[128,129,130,134]);
 for(const looktype of [128,129,130,134]){assert.ok(localOutfitPath('/assets/outfits/'+looktype+'.glb'));const actor={heroId:'adventurer',character:{outfit:{looktype}}};assert.equal(actorAppearance(actor),'outfit:'+looktype);assert.equal(actorAppearance({...actor,heroId:'nix',heroUnlocks:['nix']}),'nix');}
 assert.equal(localOutfitPath('/assets/outfits/145.glb'),null);assert.equal(RIGGED_OUTFITS[130].name,'Mage');
 assert.equal(localOutfitPath('/assets/outfits/136.glb'),null);assert.equal(localOutfitPath('/assets/outfits/0128.glb'),null);
 assert.equal(actorAppearance({heroId:'adventurer',worldCharacter:true,character:{outfit:{looktype:136}}}),'outfit:136');
 assert.equal(actorAppearance({heroId:'corsair',bot:true,enemyType:'rask',character:{outfit:{looktype:128}}}),'rask');
});

test('the canonical 24-joint spine names survive import without legacy warrior alias collisions',()=>{
 const nodes=['Hips','Spine02','Spine01','Spine'].map((id,i)=>({id,...(i?{parent:['Hips','Spine02','Spine01'][i-1]}:{}),pivot:{x:0,y:0,z:i},parts:[]}));
 const doc={format:'model-editor',version:1,model:{scene:{rig:{nodes},parts:[{id:'mesh',kind:'Mesh',sx:1,sy:1,sz:1,x:0,y:0,z:0,mesh:{positions:[0,0,0,1,0,1,0,1,2],normals:[1,0,0,1,0,0,1,0,0],uv:[0,0,1,0,0,1],indices:[0,1,2],jointNames:nodes.map(n=>n.id),skinIndices:Array(12).fill(0),skinWeights:[1,0,0,0,1,0,0,0,1,0,0,0]}}]}}};
 const asset=playerGeometry(doc);try{assert.deepEqual(asset.bones.map(b=>b.name),nodes.map(n=>n.id));assert.equal(asset.geometries[0].geometry.attributes.normal.getX(0),-1);}finally{asset.geometries.forEach(g=>g.geometry.dispose());}
});
