import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {shoalModels} from '../src/shoal-models.mjs';
import {floatingIceModels} from '../src/iceberg-models.mjs';

const executable=process.env.ASEPRITE,surface=process.env.LIGASE_SURFACE_MODULE;
if(!executable||!surface)throw Error('Set ASEPRITE to the installed executable and LIGASE_SURFACE_MODULE to its surface.lua.');
const ice=process.argv.includes('--icebergs'),models=ice?floatingIceModels:shoalModels;
const output=resolve('mods/tibia-pirates/naval/assets/'+(ice?'icebergs':'shoals'));await mkdir(output,{recursive:true});
const input=join(output,'models.json');await writeFile(input,JSON.stringify(models)+'\n');
const script=fileURLToPath(new URL('create-shoals.lua',import.meta.url));
const result=spawnSync(executable,['--batch','--script-param','surface='+surface,'--script-param','output='+output,'--script-param','input='+input,'--script',script],{windowsHide:true,encoding:'utf8',timeout:120000});
process.stdout.write(result.stdout??'');process.stderr.write(result.stderr??'');if(result.error)throw result.error;if(result.status!==0)throw Error('Model Editor export failed');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),files={};
for(const id of Object.keys(models))for(const suffix of ['-model.json','.png','.aseprite']){
  const name=id+suffix,data=await readFile(join(output,name));files[name]={bytes:data.length,sha256:sha(data)};
}
await writeFile(join(output,'provenance.json'),JSON.stringify({tool:'Installed LigAse Model Editor / Surface Creator',source:'../../src/'+(ice?'iceberg-models.mjs':'shoal-models.mjs'),brief:ice?'Five original iceberg shapes, two flat plates and a horizontal ice-path slab. Actual union-volume calibration exposes approximately 10% at rest; native P45 projection, editable solids, no external assets or generation API.':'Five original fractured sea rocks and five branching coral isles; submerged shelf and exposed tops at Z=0, true Tibia P45; no external assets or generation API.',surfaceSha256:sha(await readFile(surface)),files},null,2)+'\n');
