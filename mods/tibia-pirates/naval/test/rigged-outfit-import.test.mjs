import test from 'node:test';import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';
import * as T from '../vendor/three/three.module.min.js';
import {riggedColorRegion,sourceClips,applyRiggedOutfits,standingArmDirections,matchStandingArms} from '../scripts/import-rigged-outfits.mjs';
test('outfit paint masks distinguish hair/clothing/boots from face and unique gear',()=>{
 for(const [z,region] of [[34,1],[22,2],[12,3],[3,4]]){
  assert.equal(riggedColorRegion(129,[155,153,160],{part:'hunter-body',z}),region);
 }
 assert.equal(riggedColorRegion(129,[210,159,123],{part:'hunter-body',z:33}),0);
 assert.equal(riggedColorRegion(128,[110,65,35],{z:34,part:'citizen-mesh'}),1);
 assert.equal(riggedColorRegion(128,[12,40,140],{z:24,part:'citizen-mesh'}),2);
 assert.equal(riggedColorRegion(128,[25,24,20],{z:10,part:'citizen-mesh'}),3);
 assert.equal(riggedColorRegion(128,[110,65,35],{z:2,part:'citizen-mesh'}),4);
 assert.equal(riggedColorRegion(128,[230,180,140],{z:34,part:'citizen-mesh'}),0);
 assert.equal(riggedColorRegion(130,[220,225,230],{z:25,part:'wizard-body'}),1);
 assert.equal(riggedColorRegion(130,[70,30,110],{z:23,part:'wizard-body'}),2);
 assert.equal(riggedColorRegion(130,[70,30,110],{z:10,part:'wizard-body'}),3);
 assert.equal(riggedColorRegion(130,[20,18,22],{z:2,part:'wizard-body'}),4);
 assert.equal(riggedColorRegion(130,[70,30,110],{z:23,part:'wizard-potion'}),0);
});
test('explicit Apply backs up exact prior bytes and rejects changed sources and unverified backups',async t=>{
 const root=await mkdtemp(join(tmpdir(),'rigged-outfits-'));t.after(()=>rm(root,{recursive:true,force:true}));const staging=join(root,'staging'),directory=join(root,'active');await mkdir(staging);const sha=b=>createHash('sha256').update(b).digest('hex'),project=join(root,'source.json'),glb=join(root,'source.glb');await writeFile(project,'source');await writeFile(glb,'motion');const rows=[];for(const looktype of [128,129,130,134]){const bytes=Buffer.from('first '+looktype),file=looktype+'.glb';await writeFile(join(staging,file),bytes);rows.push({looktype,file,sha256:sha(bytes),project,glb,sourceProjectSha256:sha('source'),sourceGLBSha256:sha('motion')});}const report=join(staging,'rigged-provenance.json'),save=()=>writeFile(report,JSON.stringify({outfits:rows}));await save();await applyRiggedOutfits(staging,{directory});await applyRiggedOutfits(staging,{directory});const old=await readFile(join(directory,'128.glb'));await writeFile(join(staging,'128.glb'),'second');rows[0].sha256=sha('second');await writeFile(join(directory,'145.glb'),old);await save();await applyRiggedOutfits(staging,{directory});await assert.rejects(readFile(join(directory,'145.glb')),{code:'ENOENT'});assert.deepEqual(await readFile(join(directory,'backups',sha(old)+'.145.glb')),old);assert.deepEqual(await readFile(join(directory,'backups',sha(old)+'.128.glb')),old);
 const duplicate=rows.map((row,i)=>i===1?{...rows[0],looktype:String(rows[0].looktype)}:row);
 await writeFile(report,JSON.stringify({outfits:duplicate}));
 await assert.rejects(applyRiggedOutfits(staging,{directory}),/Incomplete staged outfit set/);
 await save();
 await writeFile(project,'changed');await assert.rejects(applyRiggedOutfits(staging,{directory}),/Source changed/);assert.equal(await readFile(join(directory,'128.glb'),'utf8'),'second');await writeFile(project,'source');await writeFile(join(staging,'128.glb'),'third');rows[0].sha256=sha('third');await save();await writeFile(join(directory,'backups',sha('second')+'.128.glb'),'invalid');await assert.rejects(applyRiggedOutfits(staging,{directory}),/Unverified backup/);assert.equal(await readFile(join(directory,'128.glb'),'utf8'),'second');
});
test('existing movement tracks scale translations once and preserve sampled quaternion motion',()=>{
 const binary=Buffer.alloc(64);[0,1,0,1,2,3,4,5,0,0,0,1,0,.3,0,.9539392].forEach((v,i)=>binary.writeFloatLE(v,i*4));const data={nodes:[{name:'Hips'}],bufferViews:[{byteOffset:0},{byteOffset:8},{byteOffset:32}],accessors:[{bufferView:0,count:2,type:'SCALAR',componentType:5126},{bufferView:1,count:2,type:'VEC3',componentType:5126},{bufferView:2,count:2,type:'VEC4',componentType:5126}],animations:['Walk','Run','Jump'].map(name=>({name,samplers:[{input:0,output:1,interpolation:'LINEAR'},{input:0,output:2,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:0,path:'translation'}},{sampler:1,target:{node:0,path:'rotation'}}]}))};
 const clips=sourceClips({data,binary},{scale:.1,nodes:[{id:'Hips',pivot:{x:0,y:1,z:0}}],bones:[{name:'Hips'}]});assert.deepEqual(clips.map(c=>c.name),['Walk','Run','Jump']);assert.deepEqual([...clips[0].tracks[0].values].map(v=>Number(v.toFixed(3))),[0,2,3.9,6,8,9.9]);
 assert.deepEqual([...clips[0].tracks[1].values],Array.from(new Float32Array(binary.buffer,binary.byteOffset+32,8)));
});

test('standing arm retarget uses world directions while preserving Hunter limb lengths',()=>{
 function skeleton(relaxed){
  const root=new T.Group(),bones=[];root.rotation.y=.17;
  for(const [side,sign] of [['Left',1],['Right',-1]]){
   let parent=root;
   for(const [index,name] of ['Arm','ForeArm','Hand'].entries()){
    const bone=new T.Bone();bone.name=side+name;
    if(!index)bone.position.set(sign*.2,1,0);
    else if(relaxed)bone.position.set(sign*.08,-.26,index===1?.04:-.02);
    else bone.position.set(sign*.35,0,0);
    parent.add(bone);parent=bone;bones.push(bone);
   }
  }
  root.updateMatrixWorld(true);return bones;
 }
 const hunter=skeleton(false),reference=standingArmDirections(skeleton(true));
 const offsets=hunter.map(b=>b.position.clone());
 matchStandingArms(hunter,reference);
 for(const [name,direction] of standingArmDirections(hunter))assert.ok(direction.angleTo(reference.get(name))<1e-6);
 for(const [i,bone] of hunter.entries())assert.deepEqual(bone.position,offsets[i]);
});
