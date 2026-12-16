import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {projectPlacements} from '../../local/placement-project.mjs';
import {validatePlacements} from '../../fishing/src/world-placements.mjs';

/** All servers inside this diagnostic process must serve the same immutable editor revision. */
export async function pinFramePlacements(directory,source=process.env.WORLD_LAG_PLACEMENTS){
 const document=source?validatePlacements(JSON.parse(await readFile(source,'utf8'))):projectPlacements.state(true).document;
 await mkdir(directory,{recursive:true});
 const file=resolve(directory,'frame-placements.json');
 await writeFile(file,JSON.stringify(document),{flag:'wx'});
 projectPlacements.file=file;
 return projectPlacements.state(true).revision;
}
