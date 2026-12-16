import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import * as T from '../vendor/three/three.module.min.js';
import { surfaceGLB, readGLB } from '../scripts/surface-pirates.mjs';
import { HeroModelLibrary, MODEL_WORLD_SCALE } from '../src/hero-models.mjs';
import { localPirateDirectory, localPiratePath } from '../src/hero-assets.mjs';
import { heroP45Camera, HERO_RASTER } from '../src/hero-appearance.mjs';
import { HEROES } from '../src/heroes.mjs';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
import { createPiratesGateway } from '../../gateway/server.mjs';

const motion = await readFile(new URL('../assets/pirates/cutthroat-rigged.glb', import.meta.url));
function fixture() {
  const { data } = readGLB(motion), basis = new T.Matrix4().set(-1,0,0,0, 0,0,1,0, 0,1,0,0, 0,0,0,1), worlds = [];
  const joints = data.skins[0].joints;
  const nodes = joints.map((index,i) => {
    const node = data.nodes[index], parent = joints.findIndex(j => data.nodes[j].children?.includes(index));
    const local = new T.Matrix4().compose(new T.Vector3(...node.translation),new T.Quaternion(...node.rotation),new T.Vector3(1,1,1));
    worlds[i] = parent < 0 ? local : worlds[parent].clone().multiply(local);
    const native = basis.clone().multiply(worlds[i]).multiply(basis), euler = new T.Euler().setFromRotationMatrix(native,'ZYX');
    const pivot = new T.Vector3().setFromMatrixPosition(worlds[i]).applyMatrix4(basis).multiplyScalar(20);
    return {id:node.name, parent: parent < 0 ? undefined : data.nodes[joints[parent]].name, kind:'joint', pivot,rx:euler.x*180/Math.PI,ry:euler.y*180/Math.PI,rz:euler.z*180/Math.PI,parts:i===0?['painted-cube']:[]};
  });
  const faces = Object.fromEntries(['xp','xn','yp','yn','zp','zn'].map(f=>[f,{x:0,y:0,width:2,height:2,known:'1001'}]));
  return {name:'Synthetic test pirate',scene:{rig:{nodes},textures:[{image:{width:2,height:2,runs:[1,0xff0000ff,1,0xff00ff00,1,0xffff0000,1,0xffffffff]}}],parts:[{id:'painted-cube',name:'Test paint',kind:'Cube',visible:true,operation:'Add',x:0,y:0,z:35,sx:8,sy:8,sz:8,surfacePaint:{padding:0,faces}}]}};
}
function pngRows(bytes) {
  const idat=[];let width,height;
  for(let i=8;i<bytes.length;){const n=bytes.readUInt32BE(i),kind=bytes.toString('ascii',i+4,i+8),body=bytes.subarray(i+8,i+8+n);if(kind==='IHDR'){width=body.readUInt32BE(0);height=body.readUInt32BE(4);}if(kind==='IDAT')idat.push(body);i+=n+12;}
  return {width,height,rows:inflateSync(Buffer.concat(idat))};
}
function bitmapDecoder(t) {
  const previous = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async blob => {
    const decoded=pngRows(Buffer.from(await blob.arrayBuffer()));
    return {width:decoded.width,height:decoded.height,closed:false,close(){this.closed=true;}};
  };
  t.after(()=>{if(previous)globalThis.createImageBitmap=previous;else delete globalThis.createImageBitmap;});
}
const fetchBytes = async url => {const bytes=await readFile(url);return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)};};

test('Surface Creator export preserves bind transforms, embedded texels and indexed hand/head attachments', () => {
  const model=fixture(),a=surfaceGLB(model,motion),b=surfaceGLB(model,motion);
  assert.deepEqual(a.bytes,b.bytes,'reproducible GLB');
  const {data,binary}=readGLB(a.bytes);
  assert.equal(data.skins[0].joints.length,24);assert.deepEqual(data.animations.map(a=>a.name),['Walk','Run','Jump']);
  assert.equal(a.report.paintedTexels,2);assert.equal(data.meshes[0].primitives.length,1);
  assert.equal(data.accessors[data.meshes[0].primitives[0].attributes.POSITION].count,24,'indexed cube retains face seams');
  const images=data.images.map(im=>{const v=data.bufferViews[im.bufferView];return pngRows(binary.subarray(v.byteOffset,v.byteOffset+v.byteLength));});
  assert.deepEqual([...images[0].rows],[0,0,0,0,255,0,255,0,255,0,0,0,255,255,0,0,0,255]);
  assert.deepEqual([...images[1].rows],[0,255,0,0,255,0,0,0,255,0,0,0,0,255,255,255,255,255]);
  const source=readGLB(motion).data;
  for(let i=0;i<24;i++) assert.ok(new T.Quaternion(...data.nodes[i].rotation).angleTo(new T.Quaternion(...source.nodes[i].rotation))<1e-6);
  model.scene.rig.nodes.find(n=>n.id==='Hips').parts=[];
  model.scene.rig.nodes.push({id:'weapon',parent:'LeftHand',kind:'attachment',parts:['painted-cube']});
  assert.equal(surfaceGLB(model,motion).report.parts,1);
  const attachment=readGLB(surfaceGLB(model,motion).bytes).data.meshes[0].primitives[0];
  assert.equal(attachment.extras.bone,'LeftHand');
});

test('painted runtime shares textures and geometry, restores neutral pose and releases shared images exactly once', async t => {
  bitmapDecoder(t);const {bytes}=surfaceGLB(fixture(),motion);
  const library=new HeroModelLibrary({fetchImpl:async()=>({ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)})});
  const asset=await library.prepare('cutthroat'),a=library.create('cutthroat'),b=library.create('cutthroat');
  t.after(()=>{a.dispose();b.dispose();library.dispose();});
  assert.ok(asset.mesh.material.map);assert.ok(asset.mesh.material.emissiveMap);
  assert.equal(a.mesh.material,b.mesh.material);assert.notEqual(a.mesh.skeleton,b.mesh.skeleton);
  assert.equal(asset.mesh.material.map.magFilter,T.NearestFilter);assert.equal(asset.mesh.geometry.groups.length,0);
  const rest=a.mesh.skeleton.bones.map(b=>b.quaternion.clone());
  a.update({heroId:'cutthroat',moving:true},0);a.update({heroId:'cutthroat',moving:true},350);b.update({heroId:'cutthroat',moving:true,running:true},0);
  assert.notEqual(a.animator.time,b.animator.time);a.update({heroId:'cutthroat'},500);
  assert.ok(a.mesh.skeleton.bones.every((b,i)=>b.quaternion.angleTo(rest[i])<1e-6));
  let disposals=0;for(const texture of [asset.mesh.material.map,asset.mesh.material.emissiveMap])texture.addEventListener('dispose',()=>disposals++);
  const image=asset.mesh.material.map.image;a.dispose();assert.equal(image.closed,false);b.dispose();library.dispose();library.dispose();
  assert.equal(disposals,2);assert.equal(image.closed,true);
});

test('local asset serving is restricted to the five exact hero GLB names',()=>{
  assert.equal(localPiratePath('/assets/pirates/../../Tibia.spr'),null);
  assert.equal(localPiratePath('/modules/naval/assets/pirates/provenance.json'),null);
  assert.equal(localPiratePath('/assets/pirates/cutthroat-rigged.glb'),localPiratePath('/modules/naval/assets/pirates/cutthroat-rigged.glb'));
});

test('installed textured TibiaPirates retain saved neutral pivots, independent motions and padded fixed scale', {skip:!process.env.TW_PIRATE_MODELS}, async t=>{
  bitmapDecoder(t);const provenance=JSON.parse(await readFile(new URL('provenance.json',localPirateDirectory)));
  const library=new HeroModelLibrary({base:localPirateDirectory,fetchImpl:fetchBytes});t.after(()=>library.dispose());
  const camera=heroP45Camera(),half=HERO_RASTER.size/2;
  for(const hero of HEROES){
    const asset=await library.prepare(hero.id),instance=library.create(hero.id),other=library.create(hero.id),report=provenance.files[hero.id+'-rigged.glb'];
    try{
      assert.ok(asset.mesh.material.map);instance.root.updateMatrixWorld(true);
      for(const pivot of report.neutralPivots){const bone=instance.scene.getObjectByName(pivot.name),actual=bone.getWorldPosition(new T.Vector3()).divideScalar(MODEL_WORLD_SCALE);actual.y+=asset.footY;assert.ok(actual.distanceTo(new T.Vector3(...pivot.position))<1e-6,hero.id+': '+pivot.name);}
      const rest=instance.mesh.skeleton.bones.map(b=>b.quaternion.clone());
      instance.update({heroId:hero.id,moving:true},0);instance.update({heroId:hero.id,moving:true},350);other.update({heroId:hero.id,moving:true,running:true},0);
      assert.notEqual(instance.animator.time,other.animator.time);assert.notEqual(instance.mesh.skeleton,other.mesh.skeleton);
      instance.update({heroId:hero.id,jumping:true},500);instance.update({heroId:hero.id},5000);assert.equal(instance.animator.clip,null);
      assert.ok(instance.mesh.skeleton.bones.every((b,i)=>b.quaternion.angleTo(rest[i])<1e-6));
      for(const clip of [null,...asset.clips])for(let n=0;n<(clip?Math.ceil(clip.duration*12):1);n++){
        instance.mixer.stopAllAction();if(clip){instance.actions.get(clip.name).reset().play();instance.mixer.setTime(n/12);}
        instance.root.rotation.y=0;instance.root.updateMatrixWorld(true);instance.mesh.skeleton.update();instance.mesh.computeBoundingBox();const box=instance.mesh.boundingBox;
        for(let facing=0;facing<8;facing++){
          instance.root.rotation.y=facing*Math.PI/4;instance.root.updateMatrixWorld(true);
          for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
            const point=new T.Vector3(x,y,z).applyMatrix4(instance.mesh.matrixWorld).project(camera),px=(point.x+1)*half,py=(1-point.y)*half;
            assert.ok(px>2&&px<HERO_RASTER.size-3&&py>2&&py<HERO_RASTER.size-3,`${hero.id} ${clip?.name} ${n}: ${px},${py}`);
          }
        }
      }
      assert.equal(instance.root.scale.x,.625);
    }finally{instance.dispose();other.dispose();}
  }
  for(const [app,prefix] of [[createShipWarsServer(),''],[createFishingServer(),'/modules/ship-wars'],[createPiratesGateway({store:{},autoTick:false}),'/modules/ship-wars']]){
    const address=await app.listen(0),base='http://127.0.0.1:'+address.port;
    try{
      for(const hero of HEROES){
        const name=hero.id+'-rigged.glb',response=await fetch(base+prefix+'/assets/pirates/'+name);
        assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'model/gltf-binary');
        assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(new URL(name,localPirateDirectory)));
        const head=await fetch(base+prefix+'/assets/pirates/'+name,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
      }
    }finally{await app.close();}
  }
});
