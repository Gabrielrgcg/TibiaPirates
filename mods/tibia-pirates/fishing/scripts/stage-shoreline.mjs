import {cp,readFile,writeFile,mkdir,statfs,readdir,stat} from 'node:fs/promises';
import {resolve,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {mainlandDirectory} from './mainland-selection.mjs';
import {readShoreProfile} from './shoreline-profile.mjs';
import {buildMainlandWorld} from './build-mainland-world.mjs';
import {buildLand} from './build-land.mjs';
import {buildWorldData} from '../../world/scripts/build-data.mjs';
import {loadWorldAtlas} from '../../world/atlas.mjs';
async function exportBytes(directory){let bytes=0;for(const entry of await readdir(directory,{withFileTypes:true})){if(entry.name==='backups'||/\.(lock|pending|next)$/.test(entry.name))continue;const path=resolve(directory,entry.name);if(entry.isSymbolicLink())throw Error('Private shoreline exports cannot contain linked files or directories.');bytes+=entry.isDirectory()?await exportBytes(path):(await stat(path)).size;}return bytes;}
const sha=b=>createHash('sha256').update(b).digest('hex');
/** Rebuild into a separate private export; never mutate an installed map or saved world. */
export async function stageShoreline({directory=resolve('assets/map/mainland'),output=resolve(dirname(directory),'shoreline-'+randomUUID()),rebuild=async output=>{await buildMainlandWorld({directory:output,assetRoot:resolve(process.env.TW_PRIVATE_ASSET_ROOT??'assets/map')});buildLand({directory:output});buildWorldData({directory:output});},verify=output=>loadWorldAtlas(output)}={}){
 directory=mainlandDirectory(directory);output=mainlandDirectory(output);if(output.toLowerCase()===directory.toLowerCase()||dirname(output).toLowerCase()!==dirname(directory).toLowerCase())throw Error('Shoreline staging needs a separate sibling export.');
 const profile=readShoreProfile(directory);if(!profile)throw Error('Apply a ModelEditor shoreline profile first.');
 const files=['shoreline-profile.json','manifest.json','profile.json','land-index.json','world-catalogue.json'],before=await Promise.all(files.map(f=>readFile(resolve(directory,f))));
 const disk=await statfs(dirname(output)),bytes=await exportBytes(directory);if(disk.bavail*disk.bsize<3*1024**3+bytes*1.25+128*1048576)throw Error('Shoreline staging needs room for its private copy, rebuilt data and 3 GiB reserve.');
 await mkdir(output);await cp(directory,output,{recursive:true,filter:path=>!['backups'].includes(basename(path))&&!/\.(lock|pending|next)$/.test(path)});
 await rebuild(output);await verify(output);
 for(let i=0;i<files.length;i++)if(!(await readFile(resolve(directory,files[i]))).equals(before[i]))throw Error('Installed export changed during staging; do not activate this build.');
 const land=JSON.parse(await readFile(resolve(output,'land-index.json'))),catalogue=JSON.parse(await readFile(resolve(output,'world-catalogue.json')));
 if(JSON.stringify(land.shoreline?.profile)!==JSON.stringify(profile)||catalogue.collisionRevision!==land.revision)throw Error('Staged shoreline, collision and world catalogue differ.');
 const receipt={version:1,directory:output,profileSha256:sha(before[0]),collisionRevision:land.revision,nativeItemsRevision:catalogue.nativeItems.revision,sourceUnchanged:true,activation:'Stop the local preview. Back up and migrate an existing saved world with the matching old/new catalogues before selecting this export. Restart using this export and the restored save together.'};
 await writeFile(resolve(output,'shoreline-build.json'),JSON.stringify(receipt,null,2)+'\n');return receipt;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2){if(!['--directory','--output'].includes(args[i])||!args[i+1])throw Error('Usage: stage-shoreline.mjs [--directory PRIVATE_EXPORT] [--output NEW_PRIVATE_EXPORT]');options[args[i].slice(2)]=args[i+1];}console.log(JSON.stringify(await stageShoreline(options),null,2));}
