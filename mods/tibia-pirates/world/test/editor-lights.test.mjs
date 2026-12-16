import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PlacementProject} from '../../local/placement-project.mjs';
import {checkModelLightFloor,fixedLightKey,fixtureModels,projectFixtures} from '../web/lighting.mjs';
import {WorldLightField} from '../web/light-field.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';

test('a movable world item of the edited model uses the same position and brightness',()=>{
 const field=new WorldLightField();field.floor=7;field.center={x:1,y:2};
 const state={crew:[],worldItems:[{id:'o',type:2053,count:1,position:{x:1,y:2,z:landFloorHeight(8)}}]};
 const model={x:.5,y:1,floor:-1,height:.95,strength:.3};
 const sources=()=>field.sources(state,{},()=>null,{'light:model:2053':model});
 const [s]=sources();assert.ok(s);assert.deepEqual([s.x,s.y,s.z,s.weight],[1.5,3,landFloorHeight(7)+.95,.3]);
 model.strength=0;assert.deepEqual(sources(),[]);
});

test('one saved model light moves and dims matching fixtures across floors and sectors',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'model-lights-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const options={file:join(dir,'placements.json'),backupDirectory:join(dir,'backups')};
 const project=new PlacementProject(options),key='light:model:1480';
 const rows=[[1.5,2.5,7,1480],[101.5,80.5,8,1480],[2.5,3.5,7,2059]];
 const model=fixtureModels(rows).get(key);
 assert.deepEqual(model,{count:2,minFloor:7,maxFloor:8});
 assert.throws(()=>checkModelLightFloor(model,8),/outside floors/);
 assert.throws(()=>checkModelLightFloor(model,-8),/outside floors/);
 const light={x:35,y:-2,floor:-1,height:2.5,strength:.25};
 await project.save({revision:project.state().revision,key,light},new Set([key]));
 const lights=new PlacementProject(options).state().document.lights;
 assert.deepEqual(Object.keys(lights),[key]);
 const legacy={x:17,y:17,floor:7,height:.5,strength:1};
 const find=projectFixtures(rows,{[fixedLightKey(rows[0])]:legacy,...lights});
 assert.deepEqual(find({x:37,y:1},6),[[36.5,.5,6,1480,2.5,.25,fixedLightKey(rows[0])]]);
 assert.deepEqual(find({x:138,y:79},7),[[136.5,78.5,7,1480,2.5,.25,fixedLightKey(rows[1])]]);
 assert.deepEqual(find({x:2,y:3},7),[rows[2]]);
 const off=projectFixtures(rows,{[key]:{...light,strength:0}});
 assert.deepEqual(off({x:37,y:1},6),[]);
 assert.deepEqual(off({x:138,y:79},7),[]);
});

test('legacy per-fixture saves keep stacked sources distinct before a shared edit',()=>{
 const row=[1.5,2.5,7,1480],light={x:6,y:5,floor:7,height:2,strength:.5};
 const key=fixedLightKey(row)+':2';
 const nearby=projectFixtures([row,row],{[key]:light})({x:1,y:2},7);
 assert.deepEqual(nearby,[ [6,5,7,1480,2,.5,key],row ]);
});

test('legacy individual and free-standing lights retain their saved sectors and strength',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'world-lights-')),project=new PlacementProject({file:join(dir,'placements.json'),backupDirectory:join(dir,'backups')});
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const source=[1.5,2.5,7,1480],other=[3.5,2.5,7,1480],key=fixedLightKey(source),keys=new Set([key]);
 const light={x:108,y:103,floor:8,height:2,strength:1.5};
 const save=(key,light,revision=project.state(true).revision)=>project.save({key,light,revision},keys);
 const old=project.state().revision;
 const saved=await save(key,light);
 assert.deepEqual(saved.document.lights[key],light);
 await assert.rejects(save(key,light,old),/another editor/);
 await assert.rejects(save(key,{...light,strength:-1}));
 const custom='light:new:12345678-abcd-4abc-8abc-123456789abc';
 await save(custom,{...light,x:111});
 const find=projectFixtures([source,other],project.state(true).document.lights);
 assert.deepEqual(find({x:1,y:2},7),[other]);
 assert.deepEqual(find({x:108,y:103},8).map(row=>row.slice(0,6)),[[111,103,8,1480,2,1.5],[108,103,8,1480,2,1.5]].sort((a,b)=>Math.hypot(a[0]-112,a[1]-112)-Math.hypot(b[0]-112,b[1]-112)));
 await save(key,null);await save(custom,null);
 assert.equal(project.state(true).document.lights,undefined);
});
