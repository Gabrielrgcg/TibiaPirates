import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {GHOST_CREW} from '../src/ghost-crew.mjs';

const library=process.argv[2];if(!library)throw Error('Usage: node install-ghost-models.mjs <Surface Creator My models directory>');
const base=resolve(library),backup=resolve(base,'backups','before-ghost-size-calibration');await mkdir(backup,{recursive:true});
for(const member of GHOST_CREW){
 const name='Ghost_Ship_Crew___'+member.name.replaceAll(' ','_')+'.json',target=resolve(base,name),rel=relative(base,target);
 if(rel.startsWith('..')||isAbsolute(rel))throw Error('Invalid model destination');
 const previous=await readFile(target),hash=createHash('sha256').update(previous).digest('hex'),saved=resolve(backup,name+'.'+hash.slice(0,12));
 try{await writeFile(saved,previous,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
 const source=new URL('../assets/ghost-crew/models/'+member.id+'.json',import.meta.url);
 JSON.parse(await readFile(source,'utf8'));await copyFile(source,target);
 if(!(await readFile(source)).equals(await readFile(target)))throw Error('Model installation mismatch');
 console.log(member.name+': installed scaled editable rig; prior model backup '+hash.slice(0,12));
}
