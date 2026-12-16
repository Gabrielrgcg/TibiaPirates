import {existsSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from '../vendor/three/three.module.min.js';
import {OUTFIT_MODELS,characterOutfit,outfitKey,colorRegion,addonVisibility} from '../src/outfit-catalog.mjs';
import {buildOutfitAsset,OutfitModelInstance} from '../src/outfit-models.mjs';
import {HeroModelLibrary} from '../src/hero-models.mjs';
import {localOutfitPath} from '../src/outfit-assets.mjs';

const localAsset=async url=>{const b=await readFile(url);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};};
function fixture(){
 const nodes=['Hips','Spine','Head','LeftArm','LeftForeArm','LeftHand','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','RightUpLeg','RightLeg','RightFoot'].map((id,i)=>({id,parent:i?'Hips':undefined,pivot:{x:0,y:0,z:i?30:20},parts:i?[]:['shirt','hair','hat']}));
 return {model:{scene:{rig:{nodes},parts:[
  {id:'shirt',name:'Citizen / Tunic chest',kind:'Cube',sx:8,sy:4,sz:10,x:0,y:0,z:28,color:0xff341306,visible:true,outfit:'citizen-male'},
  {id:'hair',name:'Citizen / Golden hair',kind:'Sphere',sx:6,sy:5,sz:5,x:0,y:0,z:38,color:0xff0e77dc,visible:true,outfit:'citizen-male'},
  {id:'hat',name:'Citizen / Hat',kind:'Cube',sx:8,sy:6,sz:2,x:0,y:0,z:40,color:0xff07112d,visible:false,outfit:'citizen-male'}]},wardrobe:{addons:{2:{parts:['hat'],replaces:['hair'],visibility:{hat:{value:true}}}},addonBaseline:{hair:{value:true}}}},regions:{shirt:'body',hair:'head',hat:null}};
}
test('all standalone wardrobe families have distinct, paired appearance IDs',()=>{
 const families=Map.groupBy(Object.values(OUTFIT_MODELS),o=>o.family);
 assert.equal(families.size,24);
 for(const pair of families.values())assert.deepEqual(pair.map(o=>o.sex).sort(),['female','male']);
});
test('all enabled native outfit looktypes map once to matching male/female model templates',{skip:!existsSync(new URL('../../../../server/data-overlay/XML/outfits.xml',import.meta.url))},async()=>{
 const xml=await readFile(new URL('../../../../server/data-overlay/XML/outfits.xml',import.meta.url),'utf8');
 const ids=[...xml.matchAll(/looktype="(\d+)"/g)].map(m=>Number(m[1])).sort((a,b)=>a-b);
 assert.deepEqual(Object.keys(OUTFIT_MODELS).map(Number).sort((a,b)=>a-b),ids);
 assert.equal(OUTFIT_MODELS[128].template,'outfit-citizen-male.json');assert.equal(OUTFIT_MODELS[136].template,'outfit-citizen-female.json');
 assert.equal(OUTFIT_MODELS[367].template,'outfit-wayfarer-male.json');
 for(const m of xml.matchAll(/type="([01])" looktype="(\d+)"/g))assert.equal(OUTFIT_MODELS[m[2]].sex,m[1]==='1'?'male':'female');
});
test('the same normalized outfit and complete visual key drive native sprites and models',()=>{
 const a={character:{outfit:{type:139,head:78,body:68,legs:58,feet:38,addons:1}}};
 assert.deepEqual(characterOutfit(a),{looktype:139,head:78,body:68,legs:58,feet:38,addons:1});
 const key=outfitKey(a);for(const part of ['head','body','legs','feet','addons']){const b=structuredClone(a);b.character.outfit[part]++;assert.notEqual(outfitKey(b),key,part);}
 assert.equal(characterOutfit({character:{outfit:{looktype:9999}}}),null);
 assert.equal(characterOutfit({outfit:{looktype:'128'}}),null);
 assert.equal(colorRegion({name:'Golden hair lock',outfit:'a'}),'head');
 assert.equal(colorRegion({name:'Leather boot sole',outfit:'a'}),'feet');
 assert.equal(colorRegion({name:'Tunic chest',outfit:'a',color:0xff341306}),'body');
 assert.equal(colorRegion({name:'Skin of face',color:0xff341306}),null);
});
test('addon combinations restore replacement hair and do not expose permanently hidden parts',()=>{
 const doc=fixture();for(let bits=0;bits<4;bits++){const v=addonVisibility(doc.model,bits);assert.equal(v.get('hair'),!(bits&2));assert.equal(v.get('hat'),Boolean(bits&2));assert.equal(v.get('shirt'),true);}
 doc.model.scene.parts[0].visible=false;assert.equal(addonVisibility(doc.model,3).get('shirt'),false);
});
test('authored geometry, per-actor colors, addons and locomotion share assets without sharing state',async t=>{
 const library=new HeroModelLibrary({fetchImpl:localAsset});t.after(()=>library.dispose());
 const motion=await library.prepare('corsair'),source=fixture(),before=JSON.stringify(source);
 const asset=buildOutfitAsset(source,motion),a=new OutfitModelInstance('outfit:128',asset),b=new OutfitModelInstance('outfit:128',asset);
 t.after(()=>{a.dispose();b.dispose();asset.mesh.geometry.dispose();asset.mesh.material.dispose();asset.mesh.skeleton.dispose();});
 assert.equal(JSON.stringify(source),before);assert.equal(a.mesh.geometry,b.mesh.geometry);assert.notEqual(a.mesh.material,b.mesh.material);assert.notEqual(a.mesh.skeleton,b.mesh.skeleton);
 a.update({heroId:'corsair',character:{outfit:{looktype:128,head:78,body:68,legs:58,feet:38,addons:2}}},0);
 b.update({heroId:'corsair',character:{outfit:{looktype:128,head:0,body:0,legs:0,feet:0,addons:0}}},0);
 assert.notDeepEqual(a.outfitUniforms.body.value,b.outfitUniforms.body.value);assert.deepEqual(a.outfitUniforms.addons.value.toArray(),[0,1]);
 const old=a.outfitUniforms.body.value.clone();a.update({heroId:'corsair',itemSlot:1,character:{outfit:{looktype:128,body:94,addons:0}},moving:true},200);
 a.update({heroId:'corsair',itemSlot:1,character:{outfit:{looktype:128,body:94,addons:0}},moving:true},500);
 assert.ok(!a.outfitUniforms.body.value.equals(old));assert.equal(a.animator.clip,'Walk');assert.ok(a.animator.time>0);
 const shader={uniforms:{},vertexShader:'#include <begin_vertex>\n#include <color_vertex>',fragmentShader:'#include <clipping_planes_fragment>\n#include <color_fragment>'};a.mesh.material.onBeforeCompile(shader,{});
 assert.ok(shader.uniforms.outfitBody);assert.ok(shader.uniforms.selectedItemSlot,'equipment and outfit shaders compose');
 assert.ok(asset.mesh.geometry.getAttribute('outfitLayer'));assert.ok(asset.mesh.geometry.getAttribute('outfitCover'));
 a.update({heroId:'corsair'},800);assert.equal(a.animator.clip,null);assert.ok(a.rest.every(r=>r.bone.quaternion.angleTo(r.quaternion)<1e-5));
});
test('local outfit paths admit only native registered looktype files',()=>{
 assert.ok(localOutfitPath('/modules/naval/assets/outfits/128.json'));
 assert.equal(localOutfitPath('/assets/outfits/128.json'),localOutfitPath('/naval/assets/outfits/128.json'));
 for(const path of ['/assets/outfits/provenance.json','/assets/outfits/../../Tibia.spr','/assets/outfits/9999.json','/assets/outfits/0128.json'])assert.equal(localOutfitPath(path),null);
});
