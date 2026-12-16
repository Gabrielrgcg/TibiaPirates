import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadMainland,MAINLAND_DIRECTORY} from '../naval/mainland.mjs';
import {createLanternMap,sourceToWorld} from '../naval/src/lantern/map.mjs';
import {WORLD_OCEAN_RISE} from '../naval/src/ocean-depth.mjs';
import {landFloorHeight} from '../naval/src/land-surfaces.mjs';
import {attachLand,registerLand} from '../naval/src/land-world.mjs';
import {validateCoastalMap} from '../naval/src/coastal-map.mjs';

const loaded=new Map();
/** Reuse the validated export/site coordinates, without loading any Lantern story or saves. */
export function loadWorldAtlas(directory=MAINLAND_DIRECTORY){
 directory=resolve(directory);if(loaded.has(directory))return loaded.get(directory);
 const inventory=JSON.parse(readFileSync(resolve(directory,'inventory.json'))),manifest=JSON.parse(readFileSync(resolve(directory,'manifest.json'))),data=JSON.parse(readFileSync(resolve(directory,'world-catalogue.json')));
 if(data.version!==2||data.nativeItems?.version!==1||data.nativeItems.sourceSha256!==inventory.sourceSha256||data.nativeItems.renderRevision!==manifest.atlas.revision)throw Error('Rebuild the version-2 private world catalogue before activating MMO controls.');
 if(inventory.sourceBounds.z1!==0||inventory.sourceBounds.z2!==15||!inventory.townSeeds.includes('Rookgaard')||data.sourceSha256!==inventory.sourceSha256||data.collisionRevision!==manifest.land.revision)throw Error('Rebuild the matching all-floor world catalogue and collision export.');
 if(data.report.missing.length||data.report.specialAttacks.length)throw Error('World creature definitions contain unsupported attacks. Rebuild the world catalogue.');
 const layout={version:2,sourceSha256:inventory.sourceSha256,sourceBounds:inventory.sourceBounds,origin:manifest.origin},mainland=loadMainland({enabled:true,directory,publicPrefix:'/pirates',oceanRise:WORLD_OCEAN_RISE,collisionBudget:32*1024*1024});
 const atlas=createLanternMap({mainland:{...mainland,lanternLayout:layout}}),temp={map:{}};attachLand(temp,atlas.profile);atlas.data=data;atlas.profile=validateCoastalMap({...atlas.profile,id:'pirates-world',name:'Rookgaard + Mainland'});registerLand(atlas.profile,temp.land.geometry);
 atlas.source=source=>temp.land.floorPoint(sourceToWorld(source,layout),source.z);atlas.floorHeight=landFloorHeight;loaded.set(directory,atlas);return atlas;
}
