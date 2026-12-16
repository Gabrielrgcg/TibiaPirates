import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {stageShoreline} from '../scripts/stage-shoreline.mjs';import {exportShoreProfile} from '../../naval/src/shore-profile.mjs';
test('game-side shoreline rebuild rejects failure and stale source without modifying the installed export',async t=>{
 const root=await mkdtemp(join(tmpdir(),'shore-stage-')),previous=process.env.TW_PRIVATE_ASSET_ROOT;process.env.TW_PRIVATE_ASSET_ROOT=root;t.after(async()=>{if(previous===undefined)delete process.env.TW_PRIVATE_ASSET_ROOT;else process.env.TW_PRIVATE_ASSET_ROOT=previous;await rm(root,{recursive:true,force:true});});
 const directory=join(root,'installed');await mkdir(directory);const profile=exportShoreProfile({width:32,inclination:45,seaLevel:16,handles:[[.25,.85],[.75,.15]]});
 for(const file of ['manifest.json','profile.json','land-index.json','world-catalogue.json'])await writeFile(join(directory,file),'{}');await writeFile(join(directory,'shoreline-profile.json'),JSON.stringify(profile));
 await assert.rejects(stageShoreline({directory,output:join(directory,'nested')}),/separate/);
 await assert.rejects(stageShoreline({directory,output:join(root,'failed'),rebuild:async()=>{throw Error('fixture build failure');}}),/fixture build/);assert.equal(await readFile(join(directory,'manifest.json'),'utf8'),'{}');
 const result=await stageShoreline({directory,output:join(root,'ready'),rebuild:async output=>{await writeFile(join(output,'land-index.json'),JSON.stringify({shoreline:{profile},revision:'abc'}));await writeFile(join(output,'world-catalogue.json'),JSON.stringify({collisionRevision:'abc',nativeItems:{revision:'items'}}));},verify:()=>{}});assert.equal(result.sourceUnchanged,true);assert.equal(result.collisionRevision,'abc');assert.equal(await readFile(join(directory,'land-index.json'),'utf8'),'{}');
 await assert.rejects(stageShoreline({directory,output:join(root,'stale'),rebuild:async()=>{await writeFile(join(directory,'manifest.json'),'changed');},verify:()=>{}}),/changed during/);
});
