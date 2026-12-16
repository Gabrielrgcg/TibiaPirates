import {access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {inspectMainland} from './inspect-mainland.mjs';
import {buildMainland} from './build-mainland.mjs';
import {buildMainlandWorld} from './build-mainland-world.mjs';
import {buildWorldScenery,assertSceneryOnlyExport} from './build-world-scenery.mjs';
import {buildPixelMap} from './build-pixel-map.mjs';
import {buildLand} from './build-land.mjs';

/** Run serially: inventory, native atlas, structures, saved scenery, collision and pixel maps. */
export async function buildMainlandBundle({directory=resolve('assets/map/mainland'),editorRoot=process.env.MODEL_EDITOR_ROOT}={}){
 if(!editorRoot)throw Error('Set MODEL_EDITOR_ROOT or pass --editor-root to the read-only local ModelEditor checkout.');
 await assertSceneryOnlyExport(directory);
 for(const file of ['core/sprite-model.mjs','core/world-scenery.mjs','core/shared-library.mjs','public/js/model.mjs'])await access(resolve(editorRoot,file));
 inspectMainland({directory});await buildMainland({directory});await buildMainlandWorld({directory});await buildWorldScenery({directory,editorRoot});const land=buildLand({directory});await buildPixelMap({directory});return land;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const value=key=>{const i=process.argv.indexOf(key);return i<0?undefined:process.argv[i+1];};await buildMainlandBundle({directory:value('--directory'),editorRoot:value('--editor-root')});}
