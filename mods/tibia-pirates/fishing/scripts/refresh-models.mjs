import {readFile,writeFile,readdir,cp,mkdir,statfs,stat} from 'node:fs/promises';
import {resolve,join,basename,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {mainlandDirectory} from './mainland-selection.mjs';
import {loadNativeModelSource} from '../../local/native-model-source.mjs';
import {exportMainlandScenery,sceneryPlacementSectors} from './export-mainland-scenery.mjs';
import {buildMainlandWorld,tagAuthoredTerrain} from './build-mainland-world.mjs';
import {buildLand} from './build-land.mjs';
import {buildPixelMap} from './build-pixel-map.mjs';
import {buildWorldData} from '../../world/scripts/build-data.mjs';
import {loadWorldAtlas} from '../../world/atlas.mjs';
import {exportShoreProfile} from '../../naval/src/shore-profile.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const copied=p=>basename(p)!=='backups'&&!/\.(lock|pending|next)$/.test(p);
async function privateBytes(directory){let total=0;for(const entry of await readdir(directory,{withFileTypes:true})){const file=join(directory,entry.name);if(!copied(file))continue;if(entry.isSymbolicLink())throw Error('Private model exports cannot contain linked files or directories.');total+=entry.isDirectory()?await privateBytes(file):(await stat(file)).size;}return total;}

/** Tile models retain their original native placement and floor, independent of decorations. */
export function structuralPlacements(world,origin,ids){
 const result=[];for(const chunk of world.chunks)for(const r of chunk.records)if(r[3]===24&&ids.has(r[5]))result.push({id:r[5],x:world.origin.x+r[0]-origin.x,y:-world.origin.y+r[1]+origin.y,z:r[2],elevation:0});return result;
}

/** Read-only editor inputs; the caller must select a new private staging directory. */
export async function refreshModels({directory=resolve('assets/map/mainland'),output,editorRoot,shoreProject}={}){
 directory=resolve(directory);editorRoot=resolve(editorRoot);output=mainlandDirectory(output);if(output===directory||output.startsWith(directory+'/')||output.startsWith(directory+'\\'))throw Error('Use a separate new private staging directory.');
 const settingsPath=join(editorRoot,'.local/settings.json'),settingsBytes=await readFile(settingsPath),settings=JSON.parse(settingsBytes),library=resolve('assets/map/tibia-world'),source=JSON.parse(await readFile(join(directory,'scenery-source.json'))),map=JSON.parse(await readFile(join(directory,'map-placements.json'))),manifestBytes=await readFile(join(directory,'manifest.json')),modelFiles=new Set(settings.library.filter(e=>e.model).map(e=>resolve(e.model)));
 for(const name of await readdir(join(library,'models')))if(name.endsWith('.model.json'))modelFiles.add(join(library,'models',name));
 const snapshots=new Map([[settingsPath,sha(settingsBytes)]]);for(const file of modelFiles)snapshots.set(file,sha(await readFile(file)));
 let shoreline;if(shoreProject){shoreProject=resolve(shoreProject);const bytes=await readFile(shoreProject),project=JSON.parse(bytes);shoreline=exportShoreProfile(project.model.shoreline.profile);snapshots.set(shoreProject,sha(bytes));}
 const oldStructures=new Set(source.items.filter(i=>i.placementKind==='tile').map(i=>i.id));source.items=source.items.filter(i=>!oldStructures.has(i.id));map.placements=map.placements.filter(p=>!oldStructures.has(p.id));
 const existing=new Set(source.items.map(i=>i.id)),candidates=settings.library.filter(e=>/^world-item-\d+$/.test(e.id)&&e.model&&!existing.has(Number(e.id.slice(11)))),{placeholderSignatures}=await import(pathToFileURL(join(editorRoot,'core/library-status.mjs')).href),signatures=await placeholderSignatures(await Promise.all(candidates.map(async e=>({id:e.id,model:JSON.parse(await readFile(e.model))})))),ids=new Set(candidates.filter(e=>!e.placeholderBaseline||e.placeholderBaseline.sha256!==signatures[e.id]).map(e=>Number(e.id.slice(11))));
 const disk=await statfs(dirname(output)),bytes=await privateBytes(directory);if(disk.bavail*disk.bsize<3*1024**3+bytes*1.25+128*1048576)throw Error('Model refresh needs staging room and a 3 GiB reserve.');
 await mkdir(output);await cp(directory,output,{recursive:true,filter:copied});
 if(shoreline){await writeFile(join(output,'shoreline-profile.json'),JSON.stringify(shoreline));const installed=JSON.parse(manifestBytes),matches=await Promise.all(installed.worldRegions.map(async r=>JSON.stringify(JSON.parse(await readFile(join(directory,r.filename))).shoreline?.profile)===JSON.stringify(shoreline)));if(matches.every(Boolean))console.log('Reusing structures compiled with the same saved shoreline profile.');else{console.log('Rebuilding the saved shoreline profile.');await buildMainlandWorld({directory:output,assetRoot:resolve(process.env.TW_PRIVATE_ASSET_ROOT??'assets/map')});}}
 const manifest=JSON.parse(await readFile(join(output,'manifest.json'))),counts=new Map(),seen=new Set();
 for(const region of manifest.worldRegions){const file=join(output,region.filename),world=JSON.parse(await readFile(file));for(const p of structuralPlacements(world,map.origin,ids)){const key=[p.id,p.x,p.y,p.z].join(':');if(seen.has(key))continue;seen.add(key);map.placements.push(p);counts.set(p.id,(counts.get(p.id)??0)+1);}}
 for(const id of ids){if(!counts.has(id))throw Error('Saved structural model is not a supported solid-ground tile: '+id);const item=await loadNativeModelSource(id);source.items.push({...item,count:counts.get(id),placementKind:'tile'});}
 // Fail before baking if new placements would exceed the unchanged streaming budget.
 sceneryPlacementSectors(map.placements);
 await writeFile(join(output,'scenery-source.json'),JSON.stringify(source));await writeFile(join(output,'map-placements.json'),JSON.stringify(map));
 const report=await exportMainlandScenery({sourcePath:join(output,'scenery-source.json'),placementPath:join(output,'map-placements.json'),library,editorRoot,output:join(output,'scenery')});manifest.scenery=report.descriptor;
 for(const region of manifest.worldRegions){const file=join(output,region.filename),world=JSON.parse(await readFile(file));tagAuthoredTerrain(world,ids,await readFile(join(output,region.atlas)));region.revision=world.revision;await writeFile(file,JSON.stringify(world));}
 await writeFile(join(output,'manifest.json'),JSON.stringify(manifest));buildLand({directory:output});buildWorldData({directory:output});await buildPixelMap({directory:output});loadWorldAtlas(output);
 for(const [file,hash]of snapshots)if(sha(await readFile(file))!==hash)throw Error('Saved editor input changed during the game build: '+file);
 if(!(await readFile(join(directory,'manifest.json'))).equals(manifestBytes))throw Error('Installed map changed during the game build.');
 const receipt={version:1,models:report.models,instances:map.placements.length,authoredModels:[...counts],sourceHashes:report.sourceHashes,editorInputs:[...snapshots],shoreProject:shoreProject??null,activation:'pending'};await writeFile(join(output,'model-refresh.json'),JSON.stringify(receipt,null,2));return receipt;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2){const key={'--directory':'directory','--output':'output','--editor-root':'editorRoot','--shore-project':'shoreProject'}[args[i]];if(!key||!args[i+1])throw Error('Usage: refresh-models.mjs --directory PRIVATE_EXPORT --output NEW_PRIVATE_EXPORT --editor-root EDITOR [--shore-project SAVED_PROJECT]');options[key]=args[i+1];}const receipt=await refreshModels(options);console.log(JSON.stringify({models:receipt.models,instances:receipt.instances,authoredModels:receipt.authoredModels,output:options.output}));}
