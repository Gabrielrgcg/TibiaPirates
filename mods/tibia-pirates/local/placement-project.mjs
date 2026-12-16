import {readFileSync,statSync} from 'node:fs';
import {mkdir,open,writeFile,rename,unlink} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {EMPTY_PLACEMENTS,validatePlacements,SCENERY_RENDER_MODES,validateLight,customLightKey} from '../fishing/src/world-placements.mjs';

const digest=document=>createHash('sha256').update(JSON.stringify(document)).digest('hex');
const refuse=(message,status=400)=>Object.assign(Error(message),{status});
export class PlacementProject{
 constructor({file=resolve(import.meta.dirname,'../data/world-placements.json'),backupDirectory=resolve(import.meta.dirname,'../../../build/world-editor/backups')}={}){this.file=file;this.backupDirectory=backupDirectory;this.checkedAt=0;}
 state(force=false){
  if(!force&&Date.now()-this.checkedAt<250){if(this.failure)throw this.failure;if(this.cached)return this.cached;}
  this.checkedAt=Date.now();let document;try{const s=statSync(this.file);if(s.size>65536)throw Error('Placement project exceeds its budget.');const stamp=[s.mtimeMs,s.ctimeMs,s.size,s.ino].join(':');if(!force&&stamp===this.stamp){this.failure=null;return this.cached;}document=validatePlacements(JSON.parse(readFileSync(this.file,'utf8')));this.stamp=stamp;}catch(error){if(error.code!=='ENOENT'){this.failure=error;throw error;}document=EMPTY_PLACEMENTS;this.stamp=null;}
  this.failure=null;return this.cached=Object.freeze({revision:digest(document),document});
 }
 async save(data,keys){
  const lightEdit=data&&Object.hasOwn(data,'light');
  const allowed=lightEdit?['revision','key','light']:['revision','key','offset','renderMode'];
  if(!data||Object.keys(data).some(k=>!allowed.includes(k))||!/^[a-f0-9]{64}$/.test(data.revision??'')||!(keys.has(data.key)||lightEdit&&customLightKey(data.key)))throw refuse(lightEdit?'Select a world light.':'Select an exported wall, tile or scenery model.');
  if(data.renderMode!==undefined&&data.renderMode!==null&&!SCENERY_RENDER_MODES.includes(data.renderMode)||data.renderMode!==undefined&&!data.key.startsWith('scenery:'))throw refuse('Representation choices apply to scenery models.');
  if(lightEdit){
   if(!data.key.startsWith('light:'))throw refuse('Select a light.');
   if(data.light!==null)validateLight(data.key,data.light);
  }else validatePlacements({version:1,entries:{[data.key]:data.offset},...(data.renderMode?{renderModes:{[data.key]:data.renderMode}}:{})});
  await mkdir(dirname(this.file),{recursive:true});let lock;try{lock=await open(this.file+'.lock','wx');}catch(error){if(error.code==='EEXIST')throw refuse('Another editor is saving this project. Retry after it finishes.',409);throw error;}
  const temporary=this.file+'.'+randomUUID()+'.next';
  try{
   const before=this.state(true);if(data.revision!==before.revision)throw refuse('Project placements changed in another editor. Reload before saving.',409);
   const entries={...before.document.entries};if(!lightEdit){if(data.offset.every(n=>n===0))delete entries[data.key];else entries[data.key]=data.offset;}
   const lights={...before.document.lights};
   if(lightEdit){if(data.light===null)delete lights[data.key];else lights[data.key]=data.light;}
   const renderModes={...before.document.renderModes};if(data.renderMode!==undefined){if(data.renderMode===null)delete renderModes[data.key];else renderModes[data.key]=data.renderMode;}
   const document=validatePlacements({version:1,lights,entries:Object.fromEntries(Object.entries(entries).sort(([a],[b])=>a.localeCompare(b))),renderModes:Object.fromEntries(Object.entries(renderModes).sort(([a],[b])=>a.localeCompare(b)))});
   const serialized=JSON.stringify(document,null,2)+'\n';
   if(Buffer.byteLength(serialized)>65536)throw refuse('Placement project exceeds its budget.');
   await mkdir(this.backupDirectory,{recursive:true});await writeFile(resolve(this.backupDirectory,before.revision+'.json'),JSON.stringify(before.document,null,2)+'\n',{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
   await writeFile(temporary,serialized,{flag:'wx'});await rename(temporary,this.file);return this.state(true);
  }finally{await lock.close();await unlink(this.file+'.lock');await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
 }
}
export const projectPlacements=new PlacementProject();
