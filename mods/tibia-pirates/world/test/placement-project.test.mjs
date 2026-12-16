import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {resolve} from 'node:path';
import {PlacementProject} from '../../local/placement-project.mjs';
test('placement saves are atomic, revision checked, backed up and reload across project instances',async t=>{
 const dir=await mkdtemp(resolve(tmpdir(),'pirates-placement-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=resolve(dir,'placements.json'),a=new PlacementProject({file,backupDirectory:resolve(dir,'backups')}),b=new PlacementProject({file,backupDirectory:resolve(dir,'backups')});
 const initial=a.state();const one=await a.save({revision:initial.revision,key:'wall:1026',offset:[.25,0,-.1]},new Set(['wall:1026']));assert.equal(one.document.entries['wall:1026'][0],.25);assert.deepEqual(b.state(true),one);
 await assert.rejects(a.save({revision:initial.revision,key:'wall:1026',offset:[1,0,0]},new Set(['wall:1026'])),/changed/);
 await assert.rejects(a.save({revision:one.revision,key:'wall:999',offset:[0,0,0]},new Set(['wall:1026'])),/exported/);
 const two=await a.save({revision:one.revision,key:'wall:1026',offset:[0,0,0]},new Set(['wall:1026']));assert.deepEqual(two.document.entries,{});assert.deepEqual(JSON.parse(await readFile(file,'utf8')),two.document);
 const results=await Promise.allSettled([a.save({revision:two.revision,key:'wall:1026',offset:[.5,0,0]},new Set(['wall:1026'])),a.save({revision:two.revision,key:'wall:1026',offset:[.75,0,0]},new Set(['wall:1026']))]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 await writeFile(file,'{"version":1,"entries":{"wall:1026":[900,0,0]}}');assert.throws(()=>b.state(true),/Placement/);
});
