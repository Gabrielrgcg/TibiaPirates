import {readFile,writeFile,cp,statfs,mkdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {encodeScenerySprites} from '../src/scenery-sprites.mjs';
import {validateSceneryIndex,validateSceneryDescriptor,SCENERY_LIMITS} from '../src/world-scenery.mjs';
import {mainlandDirectory} from './mainland-selection.mjs';

/** Add optional source sprites without rebaking edited models, textures or collision. */
export async function buildScenerySprites({directory=resolve('assets/map/mainland'),editorRoot=process.env.MODEL_EDITOR_ROOT}={}){
 directory=mainlandDirectory(directory);if(!editorRoot)throw Error('Pass --editor-root for read-only shared master anchors.');
 const file=join(directory,'manifest.json'),before=await readFile(file),manifest=JSON.parse(before),descriptor=validateSceneryDescriptor(manifest.scenery),index=validateSceneryIndex(JSON.parse(await readFile(join(directory,descriptor.filename))));
 if(index.revision!==descriptor.revision)throw Error('Scenery revision mismatch.');if(index.models.every(m=>m.sprite))return {unchanged:true,revision:index.revision};
 const bytes=descriptor.files.reduce((n,f)=>n+f.bytes,0),space=await statfs(directory);if(space.bavail*space.bsize-bytes-32*1048576<3*1024**3)throw Error('Keep the 3GiB disk reserve.');
 const source=JSON.parse(await readFile(join(directory,'scenery-source.json'))),anchors=new Map(),{sharedLibraryReader}=await import(pathToFileURL(resolve(editorRoot,'core/shared-library.mjs')).href),reader=await sharedLibraryReader({config:resolve(editorRoot,'.local/settings.json'),models:resolve('assets/map/tibia-world/models')});
 for(const item of source.items){const r=await reader.read(item);anchors.set(item.id,{...(r.model.spriteModel?.anchor??{x:item.image.width/2,y:item.image.height}),nativeOrigin:r.source.nativeOrigin});if(anchors.size%200===0)console.log('Scenery sprite anchors '+anchors.size+'/'+source.items.length);}await reader.verify();
 const sprites=encodeScenerySprites(index,source,anchors);validateSceneryIndex(index);const stamp=Date.now(),stage=join(directory,'scenery-sprites-'+stamp),target=join(directory,'scenery'),backup=join(directory,'backups','scenery-sprites-'+stamp);await cp(target,stage,{recursive:true,errorOnExist:true,force:false});await writeFile(join(stage,'sprites.bin'),sprites);
 const files=[...descriptor.files.filter(f=>f.filename!=='scenery/sprites.bin'),{filename:'scenery/sprites.bin',bytes:sprites.length}];delete index.revision;const digest=createHash('sha256').update(JSON.stringify(index));for(const f of files)if(f.filename!=='scenery/index.json')digest.update(await readFile(join(stage,f.filename.slice(8))));index.revision=digest.digest('hex');validateSceneryIndex(index);
 const indexBytes=Buffer.from(JSON.stringify(index));if(indexBytes.length>SCENERY_LIMITS.index)throw Error('Scenery sprite index exceeds its budget.');await writeFile(join(stage,'index.json'),indexBytes);files.find(f=>f.filename==='scenery/index.json').bytes=indexBytes.length;manifest.scenery=validateSceneryDescriptor({...descriptor,revision:index.revision,files});
 const report={models:index.models.length,spriteBytes:sprites.length,revision:index.revision,previousRevision:descriptor.revision,geometryUnchanged:true},exportReport=JSON.parse(await readFile(join(stage,'export-report.json')));await writeFile(join(stage,'export-report.json'),JSON.stringify({...exportReport,descriptor:manifest.scenery,bytes:files.reduce((n,f)=>n+f.bytes,0),sourceSprites:report},null,2));await writeFile(join(stage,'sprites-report.json'),JSON.stringify(report,null,2));
 if(!(await readFile(file)).equals(before))throw Error('Mainland manifest changed during sprite export.');await mkdir(join(directory,'backups'),{recursive:true});await writeFile(join(directory,'backups','manifest-sprites-'+stamp+'.json'),before,{flag:'wx'});await rename(target,backup);
 try{await rename(stage,target);await writeFile(file+'.sprites',JSON.stringify(manifest));await rename(file+'.sprites',file);}catch(error){try{await rename(target,stage);}catch{}await rename(backup,target);await writeFile(file,before);throw error;}return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const at=process.argv.indexOf('--editor-root');console.log(JSON.stringify(await buildScenerySprites({editorRoot:at>=0?process.argv[at+1]:undefined})));}
