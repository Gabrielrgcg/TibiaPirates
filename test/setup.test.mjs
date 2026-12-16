import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {configuredRoot,configure} from '../scripts/setup.mjs';

async function sandbox(t){
 const dir=await mkdtemp(join(tmpdir(),'pirates setup '));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return {dir,file:join(dir,'build','tibiacamp.json')};
}
test('a fresh install starts on Saltwind Cay without writing a setting',async t=>{
 const {file}=await sandbox(t);
 assert.equal(await configuredRoot(file,{}),undefined);
 await assert.rejects(readFile(file),{code:'ENOENT'});
});
test('incomplete private data is explained and never replaces a working selection',async t=>{
 const {file,dir}=await sandbox(t);
 await configure(['--island'],{file,env:{}});
 const previous=await readFile(file,'utf8');
 await assert.rejects(configure([dir],{file,env:{}}),/TibiaCamp[\s\S]*world-catalogue[\s\S]*Tibia\.spr[\s\S]*creatures/i);
 assert.equal(await readFile(file,'utf8'),previous);
 assert.equal(await configuredRoot(file,{}),undefined);
});
test('switching back to the island leaves saves intact and honors a one-run override',async t=>{
 const {dir,file}=await sandbox(t);
 await configure(['--island'],{file,env:{}});
 const save=join(dir,'build','keep.sqlite');
 await writeFile(save,'existing save');
 await writeFile(file,JSON.stringify({root:dir}));
 assert.equal(await configuredRoot(file,{}),dir);
 assert.equal(await configuredRoot(file,{PIRATES_CAMP_ROOT:dir+' other'}),dir+' other');
 await configure(['--island'],{file,env:{}});
 assert.equal(await configuredRoot(file,{}),undefined);
 assert.equal(await readFile(save,'utf8'),'existing save');
});
test('an invalid setting can be repaired without starting the private client',async t=>{
 const {file}=await sandbox(t);
 await configure(['--island'],{file,env:{}});
 await writeFile(file,'{');
 await assert.rejects(configuredRoot(file,{}),/npm run setup/);
 await configure(['--island'],{file,env:{}});
 assert.equal(await configuredRoot(file,{}),undefined);
});
test('a complete private folder passes setup with no files copied',{skip:!process.env.PIRATES_CAMP_ROOT},async t=>{
 const {file}=await sandbox(t);
 const root=process.env.PIRATES_CAMP_ROOT;
 await configure(['"'+root+'"'],{file,env:{}});
 assert.equal(await configuredRoot(file,{}),join(root));
 assert.deepEqual(Object.keys(JSON.parse(await readFile(file,'utf8'))),['root']);
});
