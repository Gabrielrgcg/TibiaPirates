import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {saveGameModel,prepareGameModels} from '../scripts/game-model-editor.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
test('game editor saves edited source and runtime together, rejects stale sessions and keeps recoverable originals',async t=>{
  const root=await mkdtemp(join(tmpdir(),'game-model-editor-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const models=join(root,'models');await mkdir(models);
  const source=Buffer.from(JSON.stringify({name:'Test',scene:{parts:[]}})),runtime=Buffer.from('old GLB');
  await writeFile(join(models,'corsair.json'),source);await writeFile(join(root,'corsair-rigged.glb'),runtime);
  await writeFile(join(root,'provenance.json'),JSON.stringify({files:{'corsair-rigged.glb':{sha256:sha(runtime),sourceModelSha256:sha(source)}}}));
  const request={heroId:'corsair',expectedSourceSha256:sha(source),model:{name:'Test',scene:{parts:[{rx:35,x:4}]}}};
  const convert=model=>({bytes:Buffer.from(JSON.stringify(model.scene.parts)),report:{bones:24}});
  const result=await saveGameModel(request,{directory:root,convert});
  assert.equal(result.state,'saved');assert.notEqual(result.sourceSha256,sha(source));
  assert.deepEqual(JSON.parse(await readFile(join(models,'corsair.json'))),request.model);
  assert.deepEqual(JSON.parse(await readFile(join(root,'corsair-rigged.glb'))),request.model.scene.parts);
  assert.deepEqual(await readFile(join(root,'backups',sha(runtime)+'.glb')),runtime);
  const before=await readFile(join(root,'corsair-rigged.glb'));
  await assert.rejects(saveGameModel(request,{directory:root,convert}),/changed.*reopen/i);
  await assert.rejects(saveGameModel({...request,heroId:'../../secret'},{directory:root,convert}),/model/i);
  await assert.rejects(saveGameModel({...request,expectedSourceSha256:result.sourceSha256},{directory:root,convert:()=>{throw Error('invalid rig');}}),/invalid rig/);
  assert.deepEqual(await readFile(join(root,'corsair-rigged.glb')),before);
});

test('preparing the editor accepts only the exact source bytes recorded by the active game models',async t=>{
  const root=await mkdtemp(join(tmpdir(),'game-model-source-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const source=join(root,'source'),target=join(root,'game');await mkdir(source);await mkdir(target);
  const ids=['cutthroat','corsair','buccaneer','marauder','quartermaster'],files={};
  for(const id of ids){const bytes=Buffer.from(JSON.stringify({name:id,scene:{parts:[]}}));await writeFile(join(source,id+'.json'),bytes);files[id+'-rigged.glb']={sourceModelSha256:sha(bytes)};}
  await writeFile(join(target,'provenance.json'),JSON.stringify({files}));
  await prepareGameModels(source,{directory:target});
  await writeFile(join(source,'corsair.json'),'wrong export');
  await prepareGameModels(source,{directory:target}); // Existing active edits must survive launcher restart.
  assert.equal(JSON.parse(await readFile(join(target,'models','corsair.json'))).name,'corsair');
  await rm(join(target,'models','corsair.json'));
  await assert.rejects(prepareGameModels(source,{directory:target}),/source.*match/i);
});
