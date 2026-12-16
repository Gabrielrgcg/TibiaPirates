import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {existsSync,openSync,closeSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localPirateDirectory} from '../src/hero-assets.mjs';
import {PIRATE_HEROES as HEROES} from '../src/heroes.mjs';
import {prepareGameModels} from './game-model-editor.mjs';

const root=fileURLToPath(new URL('../../../../',import.meta.url)),directory=fileURLToPath(localPirateDirectory);
const configRoot=process.env.APPDATA?join(process.env.APPDATA,'Aseprite'):process.env.ASEPRITE_CONFIG;
if(!configRoot)throw Error('Set ASEPRITE_CONFIG to your Aseprite configuration directory.');
const extension=process.env.LIGASE_SURFACE_MODULE??join(configRoot,'extensions','ligaseextent');
if(!existsSync(join(extension,'surface_rig_ui.lua')))throw Error('The LigAseExtent Model & Rig extension is required.');
const aseprite=process.env.ASEPRITE??(process.platform==='win32'?join(process.env.ProgramFiles,'Aseprite','Aseprite.exe'):'aseprite');
const source=process.argv[2];
if(source)await prepareGameModels(resolve(source));
const provenance=JSON.parse(await readFile(join(directory,'provenance.json')));
const models=HEROES.map(h=>({id:h.id,name:h.name,path:join(directory,'models',h.id+'.json'),sourceSha256:provenance.files[h.id+'-rigged.glb'].sourceModelSha256}));
for(const model of models)if(!existsSync(model.path))throw Error('Active editable source missing. Run this launcher once with the provenance-matched source model directory.');
const output=join(root,'build','game-model-editor','session-'+randomUUID());await mkdir(output,{recursive:true});
const config=join(output,'session.json');
await writeFile(config,JSON.stringify({extension,node:process.execPath,exporter:join(root,'mods','tibia-pirates','naval','scripts','game-model-editor.mjs'),directory,models,request:join(output,'apply.json')}));
const log=openSync(join(output,'aseprite.log'),'a');
try{
  const child=spawn(aseprite,['--script-param','config='+config,'--script',join(root,'mods','tibia-pirates','naval','scripts','open-game-models.lua')],{cwd:root,detached:true,stdio:['ignore',log,log],windowsHide:false});
  await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail);});child.unref();
}finally{closeSync(log);}
console.log('Opened the five active local player models. Apply saves source + runtime GLB. Reload an existing game after Apply.');
