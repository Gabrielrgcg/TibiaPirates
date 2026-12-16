import {readFileSync as read,writeFileSync as write,mkdirSync,copyFileSync,statSync,statfsSync,existsSync,readdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mainlandDirectory,mainlandSelection} from '../../fishing/scripts/mainland-selection.mjs';
import {loadMainland,MAINLAND_DIRECTORY} from '../mainland.mjs';
import {loadLanternMainland,createLanternMap,LANTERN_DIRECTORY} from '../src/lantern/map.mjs';

export {LANTERN_DIRECTORY};
/** One export supplies every mode, including the user's edited model geometry. */
export function lanternBundleFiles(manifest){
 if(!manifest.land||!manifest.scenery||!manifest.floorCommands||!manifest.doorSectors)throw Error('Build all-floor mainland collision and scenery first.');
 const files=new Set(['manifest.json','inventory.json','profile.json','land.bin','floor-mask.bin','waypoints.json','atlas.png','water.png','overview.png','sectors.bin','floors.bin','door-sectors.bin','land-index.json','land-sectors.bin']);
 for(const region of manifest.worldRegions??[])for(const name of [region.filename,region.atlas])files.add(name);
 for(const file of manifest.scenery.files)files.add(file.filename);
 for(const name of files)if(typeof name!=='string'||!/^[a-zA-Z0-9_./-]+$/.test(name)||name.startsWith('/')||name.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Invalid mainland asset path.');
 return [...files];
}
export async function buildLanternMap({directory=LANTERN_DIRECTORY,sourceDirectory=MAINLAND_DIRECTORY}={}){
 directory=mainlandDirectory(directory);sourceDirectory=mainlandDirectory(sourceDirectory);
 if(directory===sourceDirectory||existsSync(directory)&&readdirSync(directory).length)throw Error('Build Lantern into an empty staging directory, then activate after validation.');
 const {inventory}=mainlandSelection(sourceDirectory),manifest=JSON.parse(read(resolve(sourceDirectory,'manifest.json')));
 if(!inventory.townSeeds?.includes('Rookgaard'))throw Error('Build Rookgaard + mainland first.');
 loadMainland({enabled:true,directory:sourceDirectory});
 const files=lanternBundleFiles(manifest),bytes=files.reduce((sum,name)=>sum+statSync(resolve(sourceDirectory,name)).size,0),disk=statfsSync(sourceDirectory);
 if(disk.bavail*disk.bsize-bytes<3*1024**3)throw Error('Keep at least 3 GiB free after the Lantern export.');
 for(const name of files){const target=resolve(directory,name);mkdirSync(dirname(target),{recursive:true});copyFileSync(resolve(sourceDirectory,name),target);}
 const layout={version:2,sourceSha256:inventory.sourceSha256,sourceBounds:inventory.sourceBounds,origin:manifest.origin};
 write(resolve(directory,'lantern-layout.json'),JSON.stringify(layout,null,2));
 const atlas=createLanternMap({mainland:loadLanternMainland({directory})});
 const report={...layout,files:files.length,bytes,collisionRevision:atlas.index.revision,cities:atlas.cities.map(c=>({id:c.id,point:c.point,spawn:c.spawn})),sites:atlas.sites.length};
 write(resolve(directory,'lantern-report.json'),JSON.stringify(report,null,2));console.log('Lantern all-floor bundle: '+JSON.stringify(report));return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await buildLanternMap({directory:process.argv[2]??LANTERN_DIRECTORY});
