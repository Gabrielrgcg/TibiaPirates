import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {rigidSurfaceGLB} from './rigid-surface.mjs';
import {readGLB} from './surface-pirates.mjs';
import {MORTAR} from '../src/weapon-profile.mjs';

const source=process.argv[2];if(!source)throw Error('Expected <authoring bundle root> or --launcher <optimized.glb>');
const root=new URL('../assets/mortar/',import.meta.url);await mkdir(new URL('sources/',root),{recursive:true});
const provenanceURL=new URL('provenance.json',root),provenance=JSON.parse(await readFile(provenanceURL,'utf8'));
const launcher='pirate-heavy-mortar',sha=bytes=>createHash('sha256').update(bytes).digest('hex');
if(source==='--launcher'){
 if(!process.argv[3])throw Error('Expected --launcher <optimized.glb>');
 const glb=await readFile(resolve(process.argv[3])),{data}=readGLB(glb);
 if(!data.nodes.some(node=>node.name==='BarrelPivot')||data.buffers.some(buffer=>buffer.uri)||data.images.some(image=>image.uri||image.bufferView===undefined))throw Error('Expected a self-contained launcher with a BarrelPivot.');
 let triangles=0;
 for(const mesh of data.meshes)for(const primitive of mesh.primitives){
  if((primitive.mode??4)!==4)throw Error('Expected triangle primitives.');
  triangles+=data.accessors[primitive.indices??primitive.attributes.POSITION].count/3;
 }
 await writeFile(new URL(launcher+'.glb',root),glb);
 Object.assign(provenance.assets[launcher],{runtimeSource:'Artist-supplied optimized GLB',glbSha256:sha(glb),bytes:glb.length,triangles});
}else{
 await copyFile(join(resolve(source),'previews','pirate-heavy-mortar-2x.png'),new URL('preview.png',root));
 for(const name of [launcher,'pirate-mortar-cannonball']){
  const bytes=await readFile(join(resolve(source),'definitions',name+'.json')),model=JSON.parse(bytes);
  await writeFile(new URL('sources/'+name+'.json',root),bytes);await copyFile(join(resolve(source),'models',name+'.aseprite'),new URL('sources/'+name+'.aseprite',root));
  if(name===launcher&&provenance.assets[name].runtimeSource){provenance.assets[name].sourceSha256=sha(bytes);continue;}
  const glb=rigidSurfaceGLB(model,{scale:MORTAR.sourceScale,pivot:{x:0,y:0,z:name==='pirate-heavy-mortar'?41:0},origin:{x:0,y:0,z:name==='pirate-heavy-mortar'?0:15.5},movingGroups:['barrel','bore-liner','bore-floor']});
  await writeFile(new URL(name+'.glb',root),glb);provenance.assets[name]={sourceSha256:sha(bytes),glbSha256:sha(glb),bytes:glb.length};
 }
}
provenance.generator='mods/tibia-pirates/naval/scripts/import-mortar.mjs';
await writeFile(provenanceURL,JSON.stringify(provenance,null,2)+'\n');
console.log(JSON.stringify(provenance.assets));
