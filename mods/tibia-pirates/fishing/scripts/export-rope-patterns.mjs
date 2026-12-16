import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
import {ROPE_PATTERNS,ropePixels} from '../src/rope-pattern.mjs';

const output=resolve(process.argv[2]??'mods/tibia-pirates/fishing/assets/rope-patterns');
await mkdir(output,{recursive:true});
for(const pattern of ROPE_PATTERNS){
 const rgba=ropePixels(pattern),rgb=Uint8Array.from({length:pattern.width*pattern.height*3},(_,i)=>rgba[Math.floor(i/3)*4+i%3]);
 await writeFile(resolve(output,pattern.name+'.png'),encodePng(pattern.width,pattern.height,rgb));
}
console.log('Exported three original rope tiles to '+output);
