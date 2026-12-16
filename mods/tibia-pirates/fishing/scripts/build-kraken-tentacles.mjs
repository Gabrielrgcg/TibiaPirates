/** Prepares original Surface Creator recipes and sampled, direction-independent pose tracks. */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createTentacleModel,poseTentacle,TENTACLE_VARIANTS,TENTACLE_CLIPS} from '../src/tentacle-animation.mjs';
const assets=resolve(import.meta.dirname,'../assets/kraken-tentacles');
const native=process.argv.includes('--native');
const output=resolve(process.argv.slice(2).find(value=>!value.startsWith('--'))??'build/kraken-tentacles');
if(native&&!process.env.SURFACE_CREATOR_ROOT)throw Error('Set SURFACE_CREATOR_ROOT to the existing LigAseExtent checkout. Set ASEPRITE if aseprite is not on PATH.');
await mkdir(assets,{recursive:true});await mkdir(output,{recursive:true});
const manifest={version:1,name:'Kraken / articulated tentacles',camera:'Tibia oblique',palette:{body:'#633e77',suckers:'#cc8294'},
  pivot:'Planted root, local origin. +X is the strike direction; +Z is up.',clips:TENTACLE_CLIPS,models:[]};
const jobs=[];
for(const variant of TENTACLE_VARIANTS){
  const model=createTentacleModel(variant.id),name='Kraken tentacle / '+variant.name;
  const file=variant.id+'.json';
  await writeFile(resolve(assets,file),JSON.stringify({version:1,tool:'surface-model',name,...model},null,2)+'\n');
  manifest.models.push({id:variant.id,name:variant.name,file,parts:model.scene.parts.length});
  const tracks={};
  for(const [clip,config] of Object.entries(TENTACLE_CLIPS)){
    const count=Math.round(config.duration*12)+(config.loop?0:1);
    tracks[clip]={duration:config.duration,loop:config.loop,impact:config.impact??null,frames:Array.from({length:count},(_,index)=>{
      const time=index*config.duration/(config.loop?count:count-1);
      return {time,model:poseTentacle(model,{clip,time})};
    })};
  }
  const trackFile=resolve(output,variant.id+'-poses.json');
  await writeFile(trackFile,JSON.stringify({version:1,variant:variant.id,source:model,tracks}));
  jobs.push({id:variant.id,name,source:resolve(assets,file),poses:trackFile});
}
await writeFile(resolve(assets,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
await writeFile(resolve(output,'jobs.json'),JSON.stringify({version:1,output,jobs},null,2)+'\n');
console.log('Prepared three editable recipes and six sampled animation tracks in '+output);
if(native){
  const result=spawnSync(process.env.ASEPRITE??'aseprite',['--batch','--script-param',`surfaceRoot=${resolve(process.env.SURFACE_CREATOR_ROOT)}`,
    '--script-param',`jobs=${resolve(output,'jobs.json')}`,'--script',resolve(import.meta.dirname,'export-kraken-tentacles.lua')],
    {encoding:'utf8',windowsHide:true,timeout:360000,maxBuffer:2*1024*1024});
  await writeFile(resolve(output,'native.stdout.log'),result.stdout??'');
  await writeFile(resolve(output,'native.stderr.log'),result.stderr??'');
  if(result.error)throw result.error;
  if(result.status!==0||!result.stdout?.includes('TENTACLE_NATIVE_PASS'))throw Error('Surface Creator export failed. See native.stdout.log and native.stderr.log in '+output);
  const report=JSON.parse(await readFile(resolve(output,'native-validation.json'),'utf8'));
  console.log(`Surface Creator verified ${report.sourceFrames} direction views, ${report.animationFrames} animation frames, ${report.recipes} editable sources.`);
}
