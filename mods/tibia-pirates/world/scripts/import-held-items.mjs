import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export function compileHeldItem(entry,model,bakeFrame){
 const {heldItem:item,scene}=model;
 if(!Number.isSafeInteger(item?.itemId)||entry.id!=='held-item-'+item.itemId)throw Error('Native ID mismatch: '+entry.id);
 const pivot=scene.rig.nodes.find(node=>node.id==='Grip')?.pivot;
 if(!pivot||![pivot.x,pivot.y,pivot.z].every(Number.isFinite))throw Error('Missing saved Grip: '+entry.id);
 const clip=model.modelEditor?.clips?.find(c=>c.id==='native-frames');
 const order=clip?.spriteFrames??item.frames.map(f=>f.part);
 const frames=order.map((id,i)=>{
  if(bakeFrame)return {at:(clip?.keyframes[i]?.time??0)*1000,...bakeFrame(id)};
  const part=scene.parts.find(p=>p.id===id);
  const image=scene.textures.find(t=>t.id===part?.importMaterial?.map)?.image;
  if(!part?.mesh||!image)throw Error('Missing textured frame: '+entry.id+'/'+id);
  const {positions,indices,uv}=part.mesh;
  return {at:(clip?.keyframes[i]?.time??0)*1000,positions,indices,uv,image,
   position:[part.x??0,part.y??0,part.z??0],rotation:[part.rx??0,part.ry??0,part.rz??0],scale:[part.sx??1,part.sy??1,part.sz??1]};
 });
 if(!frames.length||(frames.length>1&&!(clip?.duration>0)))throw Error('Missing native animation: '+entry.id);
 return {id:item.itemId,shield:item.slot==='shield',grip:[pivot.x,pivot.y,pivot.z],duration:(clip?.duration??0)*1000,frames};
}

async function importLibrary(registry,directory){
 const {library}=JSON.parse(await readFile(registry)),index={};
 const entries=library.filter(entry=>entry.collection==='Held Items');
 if(!entries.length)throw Error('Held Items collection is empty');
 await mkdir(directory,{recursive:true});
 for(const entry of entries){
  const model=compileHeldItem(entry,JSON.parse(await readFile(resolve(dirname(registry),entry.model))));
  if(index[model.id])throw Error('Duplicate native ID: '+model.id);
  const bytes=gzipSync(JSON.stringify(model)),hash=createHash('sha256').update(bytes).digest('hex').slice(0,16);
  const file=model.id+'-'+hash+'.json.gz';
  await writeFile(join(directory,file),bytes,{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
  index[model.id]=file;
 }
 const pending=join(directory,randomUUID()+'.tmp');
 await writeFile(pending,JSON.stringify(index));await rename(pending,join(directory,'index.json'));
 console.log('Imported '+entries.length+' native held items into '+directory);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(!process.argv[2])throw Error('Pass the path to ModelEditor settings.json');
 await importLibrary(resolve(process.argv[2]),fileURLToPath(new URL('../../../../assets/client/860/held-items/',import.meta.url)));
}
