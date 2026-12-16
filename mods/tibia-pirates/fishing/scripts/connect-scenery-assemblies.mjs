import {readFile,writeFile,mkdir,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {drawWellAssemblyLayout} from '../../local/model-editor-assemblies.mjs';

/** Prepare an independent authoring assembly; native masters and runtime pack stay intact. */
export async function connectSceneryAssemblies({root,source=resolve('assets/map/mainland/scenery-source.json'),apply=false}){
 if(!root)throw Error('Pass --editor-root for the connected local ModelEditor.');root=resolve(root);const config=join(root,'.local/settings.json'),before=await readFile(config),settings=JSON.parse(before),layout=drawWellAssemblyLayout(JSON.parse(await readFile(source)).items),group=layout.groups[0];
 for(const member of group.members){const entry=settings.library.find(e=>e.id===member.id);if(!entry?.collection||entry.runtime)throw Error('Connect the native draw well pieces first.');}
 const existing=settings.library.find(e=>e.id===group.id);if(existing){if(JSON.stringify(existing.assemblyMembers)!==JSON.stringify(group.members.map(m=>m.id)))throw Error('Existing well assembly has different members.');return {unchanged:true,id:group.id};}
 if(!apply)return {dryRun:true,layout};
 const lock=await open(config+'.shared.lock','wx');try{
  if(!(await readFile(config)).equals(before))throw Error('ModelEditor settings changed during preparation.');
  const folder=join(root,'.local/tibiaweb-assemblies');await mkdir(folder,{recursive:true});const bytes=JSON.stringify(layout),plan=join(folder,createHash('sha256').update(bytes).digest('hex')+'.json');await writeFile(plan,bytes,{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});if(await readFile(plan,'utf8')!==bytes)throw Error('Assembly layout verification failed.');
  const {assembleSpriteLibrary}=await import(pathToFileURL(join(root,'tools/assemble-sprite-library.mjs')).href);return await assembleSpriteLibrary({config,layout:plan,output:join(root,'.local/tibia-world/assemblies')});
 }finally{await lock.close();await unlink(config+'.shared.lock');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const at=process.argv.indexOf('--editor-root');console.log(JSON.stringify(await connectSceneryAssemblies({root:at<0?undefined:process.argv[at+1],apply:process.argv.includes('--apply')})));}
