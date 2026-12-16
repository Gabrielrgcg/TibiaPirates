import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {mainlandCreatures} from './fixtures/mainland-creature-models.mjs';
import {CreatureModels} from '../web/creature-models.mjs';

test('the fitted Orc, Minotaur, and Dragon rigs retain their authored world scale and origin',async()=>{
 const library=new CreatureModels(async()=>{
  const scene=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(1,2,1),new T.MeshBasicMaterial());
  mesh.position.y=1;scene.add(mesh);
  return {scene,animations:['Idle','Walk','Ride'].map(name=>new T.AnimationClip(name,1,[]))};
 });
 try{
  const actors=[5,7,50,8,6,59,2,4,25,24,29,23,34,39].map(id=>({id,creature:true,nativeLooktype:id,facing:0}));
  for(const actor of actors)library.entry(actor,0);
  await Promise.resolve();await Promise.resolve();
  for(const actor of actors){
   const {mesh}=library.entry(actor,1);
   assert.deepEqual(mesh.scale.toArray(),[1,1,1],String(actor.id));
   assert.equal(mesh.position.y,0);
  }
 }finally{library.dispose();}
});

test('the reef crab loops its authored alert idle and sideways walk',async()=>{
 let path;
 const library=new CreatureModels(async url=>{
  path=new URL(url).pathname;
  const scene=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
  return {scene,animations:['Alert idle','Walk','Attack'].map(n=>new T.AnimationClip(n,1,[]))};
 });
 const crab={id:'shore',creature:true,nativeLooktype:112,facing:0,moving:false};
 try{
  library.entry(crab,0);await Promise.resolve();await Promise.resolve();
  assert.match(path,/\/assets\/creatures\/Scarlet_Reef_Crab-game\.glb$/);
  assert.equal(library.entry(crab,10).action.getClip().name,'Alert idle');
  crab.moving=true;const step=library.entry(crab,20).action;
  assert.equal(step.getClip().name,'Walk');assert.equal(step.loop,T.LoopRepeat);
  assert.strictEqual(library.entry(crab,240).action,step);
  crab.moving=false;assert.equal(library.entry(crab,300).action.getClip().name,'Alert idle');
 }finally{library.dispose();}
});

test('black sheep keeps its own dark fleece and an embarked raider keeps its animated model',async()=>{
 const load=async url=>{
  const scene=new T.Group(),material=new T.MeshBasicMaterial();
  for(const name of ['Thorax_and_haunches','Warm_brown_face']){
   const part=new T.Mesh(new T.BoxGeometry(),material);part.name=name;scene.add(part);
  }
  return {scene,animations:['Idle','Walk'].map(name=>new T.AnimationClip(name,1,[]))};
 };
 const library=new CreatureModels(load);
 const sheep={id:'black',nativeLooktype:13,terrainSupport:'creature',facing:0};
 const white={...sheep,id:'white',nativeLooktype:14},raider={id:'deck',creature:true,nativeLooktype:129,activeShipId:'ship',facing:0};
 try{
  for(const a of [sheep,white,raider])library.entry(a,0);
  await Promise.resolve();await Promise.resolve();
  const black=library.entry(sheep,10),ordinary=library.entry(white,10),pirate=library.entry(raider,10);
  assert.ok(black&&ordinary&&pirate);
  const color=(entry,name)=>entry.mesh.getObjectByName(name).material.color.getHex();
  assert.notEqual(color(black,'Thorax_and_haunches'),color(ordinary,'Thorax_and_haunches'));
  assert.equal(color(black,'Warm_brown_face'),color(ordinary,'Warm_brown_face'));
  library.retain([raider,sheep,white],20);assert.equal(library.entry(raider,20),pirate);
  for(const a of [raider,sheep]){a.moving=true;assert.equal(library.entry(a,30).action.getClip().name,'Walk');
   a.moving=false;assert.equal(library.entry(a,90).action.getClip().name,'Idle');}
 }finally{library.dispose();}
});

test('visible looktypes share assets, while each spawn owns its pose, playback and heading',async()=>{
 for(const [looktype,name,move] of [
  [55,'Behemoth','Walk'], [17,'Bonelord','Move'], [26,'Rotworm','Crawl'],
  [5,'Orc','Walk'], [15,'Troll','Walk'],
  [21,'Rat','Scurry'],
  [30,'spider','Crawl'],
  [36,'poison-spider','Crawl'],
  [31,'deer','Walk'],
  [27,'wolf','Walk'],
  [45,'bug','Crawl'],
  [28,'snake','Slither'],
  [74,'rabbit','Hop'],
  [56,'cave-rat','Scurry'],
  [33,'skeleton','Walk'],
  [111,'chicken','Walk'],
  [61,'goblin','Walk'],
  [44,'wasp','Fly'],
  [16,'bear','Walk'],
  [50,'orc-spearman','Walk'],
  [14,'sheep','Walk'],
  [25,'minotaur','Walk'],
  [18,'ghoul','Walk'],
  ...mainlandCreatures.map(([id,name,move])=>[id,name.toLowerCase().replaceAll(' ','-'),move])
 ]){
  const scene=new T.Group(),joint=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
  joint.name='Joint';scene.add(joint);
  const urls=[],library=new CreatureModels(async url=>{
   urls.push(url);
   return {scene,animations:['Idle',move].map((clip,i)=>new T.AnimationClip(clip,1,[
    new T.NumberKeyframeTrack('Joint.position[x]',[0,1],[0,i+1])
   ]))};
  });
  const a={id:'a',nativeLooktype:looktype,terrainSupport:'creature',moving:false,facing:0};
  assert.equal(library.entry({...a,terrainSupport:'npc'},0),null);
  const b={...a,id:'b',moving:true};
  library.entry(a,0);library.entry(b,0);await Promise.resolve();await Promise.resolve();
  const first=library.entry(a,10),second=library.entry(b,10);
  assert.deepEqual(urls,[new URL('../web/assets/creatures/'+name+'-animated.glb',import.meta.url).href]);
  assert.equal(first.action.getClip().name,'Idle');assert.equal(second.action.getClip().name,move);
  assert.notEqual(first.mesh.getObjectByName('Joint'),second.mesh.getObjectByName('Joint'));
  library.entry(a,1260);assert.equal(first.action.time,.25);
  library.entry(b,1410);assert.ok(Math.abs(second.action.time-.4)<1e-6);
  const initialYaw=first.mesh.rotation.y;
  a.moving=true;a.facing=Math.PI/2;
  library.entry(a,1460);assert.equal(first.action.getClip().name,move);assert.equal(first.action.time,0);
  assert.ok(Math.abs(first.mesh.rotation.y-initialYaw-Math.PI/2)<1e-8);
  library.entry(a,1960);assert.equal(first.action.time,.5);
  a.moving=false;library.entry(a,2060);assert.equal(first.action.getClip().name,'Idle');assert.equal(first.action.time,0);
  const foot={x:8,y:5,z:2},origin=new T.Vector3(8,2+first.mesh.position.y,-1);
  const hit=library.hit(a.id,new T.Raycaster(origin,new T.Vector3(0,0,-1)),foot);
  const yaw=first.mesh.rotation.y,halfDepth=first.asset.scale/(2*Math.max(Math.abs(Math.sin(yaw)),Math.abs(Math.cos(yaw))));
  assert.ok(hit&&Math.abs(hit.z-(-5+halfDepth))<1e-6,'clicks hit the posed mesh at its world position');
  assert.equal(first.mesh.position.x,0,'picking leaves the in-place rig at its capture origin');
  a.moving=true;library.retain([a,b],2160);a.moving=false;library.retain([a,b],2560);
  library.entry(a,2760);assert.ok(Math.abs(first.action.time-.2)<1e-6,'offscreen transitions keep their start time');
  library.retain([b]);assert.notEqual(library.entry(a,2100),first);
  // The stopping snapshot can arrive while the last tile is still being drawn.
  b.worldPosition={x:3,y:1,z:0};
  const before=new Map([[b.id,{...b,worldPosition:{x:2,y:1,z:0}}]]);
  b.moving=false;
  library.retain([b],2800,before);
  const crossing=library.entry(b,2800);
  assert.equal(crossing.action.getClip().name,move);
  assert.ok(crossing.action.time>0,'the final interpolated step keeps its phase');
  library.retain([b],2900);
  assert.equal(library.entry(b,2900).action.getClip().name,'Idle');
  library.dispose();
 }
});

test('the game crab shares its prepared mesh while each crab animates and picks independently',async()=>{
 const library=new CreatureModels(async()=>{
  const scene=new T.Group(),bone=new T.Bone(),paint=new T.MeshBasicMaterial();
  bone.name='Carapace';scene.add(bone);
  const geometry=new T.BoxGeometry(1,1,1),count=geometry.attributes.position.count;
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(new Uint16Array(count*4),4));
  const weights=new Float32Array(count*4);for(let i=0;i<count;i++)weights[i*4]=1;
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  const mesh=new T.SkinnedMesh(geometry,paint);scene.add(mesh);mesh.bind(new T.Skeleton([bone]));
  return {scene,animations:['Alert idle','Walk'].map(name=>new T.AnimationClip(name,1,[new T.NumberKeyframeTrack('Carapace.position[y]',[0,1],[0,.5])]))};
 });
 const actor={id:'a',nativeLooktype:112,creature:true,facing:0};
 try{
  library.entry(actor,0);await Promise.resolve();await Promise.resolve();
  const entry=library.entry(actor,0),parts=[];entry.mesh.traverse(n=>{if(n.isSkinnedMesh)parts.push(n);});
  assert.equal(parts.length,1);assert.equal(parts[0].geometry.index.count,36);
  const other=library.entry({...actor,id:'b'},0);library.entry(actor,500);
  assert.equal(parts[0].skeleton.bones[0].position.y,.25);assert.equal(other.mesh.getObjectByName('Carapace').position.y,0);
  assert.ok(library.hit('a',new T.Raycaster(new T.Vector3(.06,.2,2),new T.Vector3(0,0,-1)),{x:0,y:0,z:0}));
 }finally{library.dispose();}
});

test('the installed game crab has one skinned primitive below the 2,000 triangle cap',async t=>{
 const {readFile}=await import('node:fs/promises');
 let bytes;
 try{bytes=await readFile(new URL('../web/assets/creatures/Scarlet_Reef_Crab-game.glb',import.meta.url));}
 catch(e){if(e.code==='ENOENT'){t.skip('Private game crab is not installed');return;}throw e;}
 const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
 const primitives=doc.nodes.filter(n=>n.mesh!==undefined).flatMap(n=>doc.meshes[n.mesh].primitives);
 assert.equal(primitives.length,1);
 const [part]=primitives;assert.equal(part.mode??4,4);
 const triangles=doc.accessors[part.indices].count/3;
 assert.ok(Number.isInteger(triangles)&&triangles>0&&triangles<2000);
 assert.ok(part.attributes.JOINTS_0!==undefined&&part.attributes.WEIGHTS_0!==undefined);
 assert.equal(doc.skins[0].joints.length,38);
 assert.deepEqual(doc.animations.map(clip=>clip.name),['Alert idle','Walk','Attack']);
 assert.equal(doc.images[0].mimeType,'image/png');
 assert.ok(doc.materials[part.material].pbrMetallicRoughness.baseColorTexture);
});
