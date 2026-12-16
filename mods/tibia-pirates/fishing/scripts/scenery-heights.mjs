import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {LAND_VERTICAL_LAYOUT} from '../../naval/src/land-surfaces.mjs';
import {decodeSceneryPlacements,validateSceneryIndex,validateSceneryDescriptor,SCENERY_LIMITS} from '../src/world-scenery.mjs';

/** Re-anchor the saved pack without rebaking or modifying any authored geometry/texture. */
export function bindSceneryHeights({directory,heights,collisionRevision}){
 const path=resolve(directory,'manifest.json'),manifest=JSON.parse(readFileSync(path));if(!manifest.scenery)return null;
 const descriptor=validateSceneryDescriptor(manifest.scenery),file=resolve(directory,'scenery/index.json'),index=validateSceneryIndex({...JSON.parse(readFileSync(file)),vertical:LAND_VERTICAL_LAYOUT}),placements=readFileSync(resolve(directory,'scenery/placements.bin')),used=new Set();
 for(const sector of index.sectors)for(const p of decodeSceneryPlacements(placements.subarray(sector[2],sector[2]+sector[3]),index.models.length))used.add([index.origin.x+p.x,index.origin.y-p.y-1,p.z].join(':'));

 index.heights=heights.filter(h=>used.has(h.slice(0,3).join(':'))).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);index.vertical=LAND_VERTICAL_LAYOUT;index.collisionRevision=collisionRevision;delete index.revision;
 const hash=createHash('sha256').update(JSON.stringify(index));for(const f of descriptor.files)if(f.filename!=='scenery/index.json')hash.update(readFileSync(resolve(directory,f.filename)));index.revision=hash.digest('hex');validateSceneryIndex(index);
 const bytes=Buffer.from(JSON.stringify(index));if(bytes.length>SCENERY_LIMITS.index)throw Error('Scenery height anchors exceed the existing index budget.');
 manifest.scenery=validateSceneryDescriptor({...descriptor,revision:index.revision,files:descriptor.files.map(f=>({...f,bytes:f.filename==='scenery/index.json'?bytes.length:f.bytes}))});
 writeFileSync(file+'.next',bytes);renameSync(file+'.next',file);writeFileSync(path+'.next',JSON.stringify(manifest));renameSync(path+'.next',path);
 return {heights:index.heights.length,indexBytes:bytes.length,revision:index.revision};
}
