import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {validateSceneryIndex,decodeSceneryGeometry} from '../src/world-scenery.mjs';
import {alignBoundaryModels,isBoundaryScenery} from '../src/scenery-boundary.mjs';
import {bindSceneryHeights} from './scenery-heights.mjs';
import {mainlandDirectory} from './mainland-selection.mjs';
/** Reposition the existing baked pack inside an isolated export, preserving masters and atlas pixels. */
export function alignSceneryPack({directory}={}){
 if(!directory)throw Error('Pass an isolated native export directory.');directory=mainlandDirectory(directory);if(directory===resolve('assets/map/mainland'))throw Error('Align in a staging export before activating it.');
 const file=resolve(directory,'scenery/index.json'),index=validateSceneryIndex(JSON.parse(readFileSync(file))),geometryFile=resolve(directory,'scenery/geometry.bin'),bytes=readFileSync(geometryFile),meshes=new Map();
 for(const m of index.models)if(isBoundaryScenery(m.id)){const g=decodeSceneryGeometry(bytes.subarray(m.offset,m.offset+m.length),m);meshes.set(m.id,{positions:g.position,normals:g.normal,uv:g.uv,indices:g.index,bounds:[...m.bounds]});}
 const report=alignBoundaryModels(meshes);if(!report.records.length)return report;
 for(const m of index.models)if(meshes.has(m.id)){m.bounds=meshes.get(m.id).bounds;delete m.boundary;}validateSceneryIndex(index);
 writeFileSync(geometryFile+'.next',bytes);renameSync(geometryFile+'.next',geometryFile);writeFileSync(file+'.next',JSON.stringify(index));renameSync(file+'.next',file);
 const bound=bindSceneryHeights({directory,heights:index.heights??[],collisionRevision:index.collisionRevision});report.revision=bound.revision;writeFileSync(resolve(directory,'scenery/alignment-report.json'),JSON.stringify(report,null,2));return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)console.log(JSON.stringify(alignSceneryPack({directory:process.argv[2]})));
