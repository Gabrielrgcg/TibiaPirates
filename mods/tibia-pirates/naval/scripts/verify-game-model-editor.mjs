import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localPirateDirectory} from '../src/hero-assets.mjs';
import {readGLB} from './surface-pirates.mjs';

if(process.env.TW_GAME_MODEL_NATIVE_QA!=='1'){
  console.log('SKIP: set TW_GAME_MODEL_NATIVE_QA=1 for the local Aseprite save/reopen check.');
}else{
  const aseprite=process.env.ASEPRITE;if(!aseprite)throw Error('Set ASEPRITE to your existing executable.');
  const root=fileURLToPath(new URL('../../../../',import.meta.url)),directory=join(root,'build','game-model-editor-qa'),active=fileURLToPath(localPirateDirectory);
  await mkdir(join(directory,'models'),{recursive:true});
  for(const file of ['models/corsair.json','corsair-rigged.glb','provenance.json'])await copyFile(join(active,file),join(directory,file));
  const extension=process.env.LIGASE_SURFACE_MODULE??join(process.env.APPDATA,'Aseprite','extensions','ligaseextent');
  const request=join(directory,'apply.json'),configPath=join(directory,'session.json');
  await writeFile(configPath,JSON.stringify({extension,node:process.execPath,exporter:join(root,'mods','tibia-pirates','naval','scripts','game-model-editor.mjs'),directory,request,models:[{id:'corsair',name:'Pirate Corsair',path:join(directory,'models','corsair.json')}]}));
  const before=await readFile(join(directory,'corsair-rigged.glb'));
  const args=['--batch'];
  args.push('--script-param','config='+configPath,'--script-param','noAutoOpen=true','--script-param','launcher='+join(root,'mods','tibia-pirates','naval','scripts','open-game-models.lua'),'--script',join(root,'mods','tibia-pirates','naval','scripts','verify-game-model-editor.lua'));
  const result=spawnSync(aseprite,args,{timeout:90000,encoding:'utf8',windowsHide:true});
  await writeFile(join(directory,'native.log'),(result.stdout??'')+(result.stderr??''));
  assert.equal(result.status,0,result.error?.message??result.stdout+result.stderr);
  assert.match(result.stdout,/GAME_MODEL_EDITOR_NATIVE_PASSED/);
  const after=await readFile(join(directory,'corsair-rigged.glb'));assert.notDeepEqual(before,after);
  const glb=readGLB(after);assert.deepEqual(glb.data.animations.map(a=>a.name),['Walk','Run','Jump']);
  const saved=JSON.parse(await readFile(join(directory,'provenance.json'))).files['corsair-rigged.glb'];
  assert.equal(saved.sha256,createHash('sha256').update(after).digest('hex'));
  console.log('PASS: native Aseprite rotate + move + Apply + source/GLB save + visible pixel change + reopen; original game files unchanged.');
}
