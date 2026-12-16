import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PlacementProject} from '../../local/placement-project.mjs';
import {validatePlacements,placementRenderMode,placementOffset} from '../../fishing/src/world-placements.mjs';

test('representation overrides are bounded scenery-only choices and preserve old placement documents',()=>{
 const legacy=validatePlacements({version:1,entries:{}});assert.equal(placementRenderMode(legacy,'scenery',2700),null);
 const doc=validatePlacements({version:1,entries:{'scenery:2700':[.1,0,0]},renderModes:{'scenery:2700':'billboard','scenery:2767':'model'}});
 assert.equal(placementRenderMode(doc,'scenery',2700),'billboard');assert.deepEqual(placementOffset(doc,'scenery',2700),[.1,0,0]);assert(Object.isFrozen(doc.renderModes));
 for(const renderModes of [{'wall:1':'billboard'},{'scenery:1':'invalid'},{'../model':'model'},{'scenery:0':'model'}])assert.throws(()=>validatePlacements({version:1,entries:{},renderModes}));
});
test('saving model/billboard changes preserves offsets and reloads, backs up and rejects stale editors',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'render-mode-'));t.after(()=>rm(directory,{recursive:true,force:true}));const options={file:join(directory,'placements.json'),backupDirectory:join(directory,'backups')},project=new PlacementProject(options),keys=new Set(['scenery:2700']);
 const first=await project.save({revision:project.state().revision,key:'scenery:2700',offset:[.25,0,0],renderMode:'billboard'},keys);assert.equal(first.document.renderModes['scenery:2700'],'billboard');
 const second=await project.save({revision:first.revision,key:'scenery:2700',offset:[.5,0,0]},keys);assert.equal(second.document.renderModes['scenery:2700'],'billboard');assert.deepEqual(new PlacementProject(options).state().document,second.document);
 await assert.rejects(project.save({revision:first.revision,key:'scenery:2700',offset:[0,0,0],renderMode:'model'},keys),/changed/);
 const third=await project.save({revision:second.revision,key:'scenery:2700',offset:[.5,0,0],renderMode:null},keys);assert.equal(third.document.renderModes,undefined);assert.deepEqual(third.document.entries['scenery:2700'],[.5,0,0]);
});

test('flat scenery appearance persists and resets independently of placement offsets',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'flat-placement-'));t.after(()=>rm(dir,{recursive:true,force:true}));const options={file:join(dir,'project.json'),backupDirectory:join(dir,'backups')},project=new PlacementProject(options),keys=new Set(['scenery:2700']);
 const saved=await project.save({revision:project.state().revision,key:'scenery:2700',offset:[.25,0,.1],renderMode:'flat'},keys);assert.equal(new PlacementProject(options).state().document.renderModes['scenery:2700'],'flat');const reset=await project.save({revision:saved.revision,key:'scenery:2700',offset:[.25,0,.1],renderMode:null},keys);assert.equal(reset.document.renderModes,undefined);assert.deepEqual(reset.document.entries['scenery:2700'],[.25,0,.1]);
});
