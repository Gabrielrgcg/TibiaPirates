import {readFile,writeFile,mkdir,rename,unlink,statfs} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {createHash,randomUUID} from 'node:crypto';
import * as T from '../vendor/three/three.module.min.js';
import {playerGeometry,playerMask,encodePlayerGLB} from './import-standard-player.mjs';
import {playerColorRegion} from '../src/player-colors.mjs';
import {HeroModelLibrary} from '../src/hero-models.mjs';import {outfitClips} from '../src/outfit-animation.mjs';
import {RIGGED_OUTFITS} from '../src/outfit-catalog.mjs';import {localOutfitDirectory} from '../src/outfit-assets.mjs';import {readGLB} from './surface-pirates.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const existing=async file=>{try{return await readFile(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
export function riggedColorRegion(looktype,rgb,{z,part}){
 const [r,g,b]=rgb,max=Math.max(...rgb),min=Math.min(...rgb);
 if(looktype===134)return playerColorRegion(rgb,{z,part});
 if(looktype===128){if(z>28&&r>g*1.4&&g>b*1.12&&r<180)return 1;if(z>16&&b>r*1.3&&b>g*1.05)return 2;if(z>4&&z<19&&max<90)return 3;if(z<4)return 4;return 0;}
 if(looktype===129){
  // The Hunter wears neutral cloth, with painted skin, belt and quiver.
  if(part!=='hunter-body'||max-min>40||min<60)return 0;
  if(z>=28)return 1;
  if(z>=18)return 2;
  return z>=6?3:4;
 }
 if(looktype!==130||part!=='wizard-body')return 0;
 if(z>17&&min>120&&max-min<55)return 1;
 if(z<5&&max<80)return 4;
 if(z<30&&b>g*1.15&&r>g*1.1)return z<18?3:2;
 return 0;
}
export function sourceClips(source,asset){
 const {data,binary}=source,origin=asset.nodes.find(n=>n.id==='Hips').pivot,offset=[origin.x*asset.scale,0,-origin.y*asset.scale];
 const read=id=>{const a=data.accessors[id],v=data.bufferViews[a.bufferView],size={SCALAR:1,VEC3:3,VEC4:4}[a.type];if(a.componentType!==5126||!size||a.sparse)throw Error('Expected sampled floating point motion');const values=[];for(let i=0;i<a.count;i++)for(let j=0;j<size;j++)values.push(binary.readFloatLE((v.byteOffset??0)+(a.byteOffset??0)+i*(v.byteStride??size*4)+j*4));if(!values.every(Number.isFinite))throw Error('Invalid motion values');return values;};
 if(data.animations?.map(c=>c.name).join(',')!=='Walk,Run,Jump')throw Error('Expected existing Walk, Run and Jump');
 return data.animations.map(c=>new T.AnimationClip(c.name,-1,c.channels.map(channel=>{const sampler=c.samplers[channel.sampler],name=data.nodes[channel.target.node].name,path=channel.target.path;if(!asset.bones.some(b=>b.name===name)||!['rotation','translation'].includes(path)||sampler.interpolation!=='LINEAR')throw Error('Unsupported motion channel');const times=read(sampler.input),values=read(sampler.output);if(path==='translation')for(let i=0;i<values.length;i++)values[i]=values[i]*asset.scale/.05+(name==='Hips'?offset[i%3]:0);return path==='rotation'?new T.QuaternionKeyframeTrack(name+'.quaternion',times,values):new T.VectorKeyframeTrack(name+'.position',times,values);} )));
}
function standingArms(bones){
 const byName=new Map(bones.map(bone=>[bone.name,bone]));
 const segments=[];
 for(const side of ['Left','Right']){
  for(const [start,end] of [['Arm','ForeArm'],['ForeArm','Hand']]){
   const joint=byName.get(side+start),tip=byName.get(side+end);
   if(!joint||tip?.parent!==joint)throw Error('Expected an upper arm, forearm and hand on each side');
   segments.push({joint,tip});
  }
 }
 return segments;
}

function armDirection({joint,tip}){
 return tip.getWorldPosition(new T.Vector3()).sub(joint.getWorldPosition(new T.Vector3())).normalize();
}

export function standingArmDirections(bones){
 return new Map(standingArms(bones).map(segment=>[segment.joint.name,armDirection(segment)]));
}

export function matchStandingArms(bones,directions){
 for(const segment of standingArms(bones)){
  const joint=segment.joint,world=joint.getWorldQuaternion(new T.Quaternion());
  const delta=new T.Quaternion().setFromUnitVectors(armDirection(segment),directions.get(joint.name));
  joint.quaternion.copy(joint.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(delta).multiply(world)).normalize();
  joint.updateWorldMatrix(false,true);
 }
}

function completeOutfitSet(entries){
 const expected=Object.values(RIGGED_OUTFITS);
 if(!Array.isArray(entries)||entries.length!==expected.length)return false;
 const ids=new Set(entries.map(entry=>entry?.looktype));
 return expected.every(outfit=>ids.has(outfit.looktype));
}

export async function prepareRiggedOutfits(entries,{output}={}){
 if(!output||!completeOutfitSet(entries))throw Error('Provide all registered rigged outfits and an ignored staging directory');
 const records=[],library=new HeroModelLibrary({fetchImpl:async url=>{const b=await readFile(url);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};}});await mkdir(output,{recursive:true});
 try{
  // Citizen supplies the arm directions regardless of the manifest order.
  const ordered=[entries.find(entry=>entry.looktype===128),...entries.filter(entry=>entry.looktype!==128)];
  let standingDirections;
  for(const entry of ordered){
   const outfit=RIGGED_OUTFITS[entry.looktype];
   const project=await readFile(entry.project),input=await readFile(entry.glb);
   const sourceProjectSha256=sha(project),sourceGLBSha256=sha(input);
   if((entry.projectSha256&&sourceProjectSha256!==entry.projectSha256)||(entry.glbSha256&&sourceGLBSha256!==entry.glbSha256))throw Error('Source changed before import');
   const doc=JSON.parse(project),raw=readGLB(input);
   const triangles=doc.model.scene.parts.reduce((n,part)=>n+part.mesh.indices.length/3,0);
   if(!Number.isInteger(triangles)||triangles<2000||triangles>3000)throw Error('Expected 2,000–3,000 triangles');
   const inputTriangles=raw.data.meshes.flatMap(mesh=>mesh.primitives).reduce((n,primitive)=>n+raw.data.accessors[primitive.indices].count/3,0);
   const id=outfit.name.toLowerCase()+'-male';
   if(inputTriangles!==triangles||doc.model.outfitModel?.id!==id||raw.data.extras?.outfitModel?.id!==id||raw.data.skins?.[0]?.joints.length!==outfit.bones)throw Error('Select the matching male outfit project and GLB');
   const asset=playerGeometry(doc);
   try{
    if(asset.bones.length!==outfit.bones)throw Error('Unexpected source skeleton');
    if(entry.looktype===128){
     standingDirections=standingArmDirections(asset.bones);
    }else if(entry.looktype===129){
     matchStandingArms(asset.bones,standingDirections);
    }
    const texture=playerMask(doc.model.scene,{classify:(rgb,p)=>riggedColorRegion(entry.looktype,rgb,p)});
    const retarget=entry.looktype===134||entry.looktype===129;
    const clips=retarget?outfitClips(await library.prepare('corsair'),asset.bones):sourceClips(raw,asset);
    const metadata={looktype:entry.looktype,name:outfit.name,triangles,sourceProjectSha256,sourceGLBSha256};
    const bytes=encodePlayerGLB(asset,clips,texture,{outfit:metadata});
    await writeFile(join(output,outfit.file),bytes);
    records.push({...metadata,file:outfit.file,sha256:sha(bytes),bytes:bytes.length,bones:asset.bones.length,height:1.4,
     regionTexels:texture.counts,clips:clips.map(c=>({name:c.name,duration:c.duration})),project:resolve(entry.project),glb:resolve(entry.glb)});
    console.log('Prepared',outfit.name,triangles,'triangles',bytes.length,'bytes');
   }finally{asset.geometries.forEach(g=>g.geometry.dispose());}
  }
 }finally{library.dispose();}
 const report={version:1,source:'User-supplied low-poly rigged ModelEditor projects',outfits:records};await writeFile(join(output,'rigged-provenance.json'),JSON.stringify(report,null,2)+'\n');return report;
}
export async function applyRiggedOutfits(staging,{directory=fileURLToPath(localOutfitDirectory)}={}){
 const report=JSON.parse(await readFile(join(staging,'rigged-provenance.json')));if(!completeOutfitSet(report.outfits))throw Error('Incomplete staged outfit set');const disk=await statfs(dirname(directory));if(disk.bavail*disk.bsize<3*2**30)throw Error('Keep 3GiB free before outfit import');await mkdir(directory,{recursive:true});const lock=join(directory,'.rigged-import.lock');await writeFile(lock,String(process.pid),{flag:'wx'});
 try{const plans=[];for(const row of report.outfits){if(!RIGGED_OUTFITS[row.looktype]||row.file!==RIGGED_OUTFITS[row.looktype].file)throw Error('Unexpected staged path');if(sha(await readFile(row.project))!==row.sourceProjectSha256||sha(await readFile(row.glb))!==row.sourceGLBSha256)throw Error('Source changed since preparation');const bytes=await readFile(join(staging,row.file));if(sha(bytes)!==row.sha256)throw Error('Staged model changed');plans.push({file:row.file,bytes});}plans.push({file:'rigged-provenance.json',bytes:await readFile(join(staging,'rigged-provenance.json'))});plans.push({file:'145.glb',bytes:null});for(const p of plans)p.before=await existing(join(directory,p.file));
  for(const p of plans){if(p.bytes?p.before?.equals(p.bytes):!p.before)continue;const destination=join(directory,p.file),current=await existing(destination);if((current?sha(current):null)!==(p.before?sha(p.before):null))throw Error('Active outfit changed');if(p.before){const backup=join(directory,'backups',sha(p.before)+'.'+p.file);await mkdir(dirname(backup),{recursive:true});await writeFile(backup,p.before,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});if(!(await readFile(backup)).equals(p.before))throw Error('Unverified backup');}if(!p.bytes){const latest=await existing(destination);if(!latest?.equals(p.before))throw Error('Retired outfit changed before removal');await unlink(destination);continue;}const pending=destination+'.'+randomUUID()+'.pending';try{await writeFile(pending,p.bytes,{flag:'wx'});if(!(await readFile(pending)).equals(p.bytes))throw Error('Pending write verification failed');const latest=await existing(destination);if((latest?sha(latest):null)!==(p.before?sha(p.before):null))throw Error('Active outfit changed before apply');await rename(pending,destination);if(!(await readFile(destination)).equals(p.bytes))throw Error('Outfit write verification failed');}finally{await unlink(pending).catch(e=>{if(e.code!=='ENOENT')throw e;});}}
  return report;
 }finally{await unlink(lock);}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const [manifest,output]=process.argv.slice(2);if(!manifest||!output)throw Error('Usage: node import-rigged-outfits.mjs <manifest.json> <ignored staging directory> [--apply]');await prepareRiggedOutfits(JSON.parse(await readFile(manifest)),{output:resolve(output)});if(process.argv.includes('--apply'))await applyRiggedOutfits(resolve(output));}
