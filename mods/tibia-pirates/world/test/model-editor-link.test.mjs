import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {modelEditorLibraryUrl,openLocalModelEditor} from '../../local/model-editor-link.mjs';
import {drawWellAssemblyLayout} from '../../local/model-editor-assemblies.mjs';
import {createWorldEditor} from '../../local/world-editor.mjs';
import {PlacementProject} from '../../local/placement-project.mjs';

test('ModelEditor links carry only a known native library ID to a loopback HTTP origin',()=>{
 assert.equal(modelEditorLibraryUrl('http://127.0.0.1:1234/','scenery:2786'),'http://127.0.0.1:1234/?library=world-item-2786');
 for(const base of ['https://example.com/','http://127.0.0.1.evil/','file:///model','http://user:secret@localhost/','http://localhost/path/','http://localhost/?token=x'])assert.throws(()=>modelEditorLibraryUrl(base,'scenery:2700'));
 for(const key of ['scenery:0','scenery:99999','../model','actor:918'])assert.throws(()=>modelEditorLibraryUrl('http://localhost/',key));
 for(const key of ['tile:918','wall:1026'])assert.match(modelEditorLibraryUrl('http://localhost/',key),/library=world-item-/);
});
test('opening any joined piece resolves its registered whole model without grouping unrelated rocks',()=>{
 const settings={library:[{id:'world-item-1368',collection:'World'},{id:'world-item-1369',collection:'World'},{id:'world-well-1368',collection:'World',assemblyMembers:['world-item-1368','world-item-1369']},{id:'world-item-1286',collection:'World'},{id:'world-rock-1286',collection:'World',assemblyMembers:['world-item-1286','world-item-1287']}]};
 for(const id of [1368,1369])assert.equal(new URL(modelEditorLibraryUrl('http://localhost/','scenery:'+id,settings)).searchParams.get('library'),'world-well-1368');
 assert.equal(new URL(modelEditorLibraryUrl('http://localhost/','scenery:1286',settings)).searchParams.get('library'),'world-rock-1286');
 assert.equal(new URL(modelEditorLibraryUrl('http://localhost/','scenery:1290',settings)).searchParams.get('library'),'world-item-1290');
 const duplicate=structuredClone(settings);duplicate.library.push({id:'another',collection:'World',assemblyMembers:['world-item-1368']});assert.throws(()=>modelEditorLibraryUrl('http://localhost/','scenery:1368',duplicate),/multiple joined models/i);
 const otherCollection=structuredClone(settings);otherCollection.library[2].collection='Other';assert.equal(new URL(modelEditorLibraryUrl('http://localhost/','scenery:1368',otherCollection)).searchParams.get('library'),'world-item-1368');
});
test('the joined well uses native canvas overhangs and retains both source IDs',()=>{
 const items=[{id:1368,nativeOrigin:{x:-32,y:-32},image:{width:64,height:64}},{id:1369,nativeOrigin:{x:0,y:-32},image:{width:32,height:64}}],layout=drawWellAssemblyLayout(items);
 assert.deepEqual(layout.groups[0].members,[{id:'world-item-1368',x:0,y:0},{id:'world-item-1369',x:64,y:0}]);assert.throws(()=>drawWellAssemblyLayout(items.slice(0,1)),/1369/);
});
test('the explicit Open action hands the complete assembly to the running tool',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'joined-model-link-'));t.after(()=>rm(directory,{recursive:true,force:true}));const config=join(directory,'settings.json'),serverFile=join(directory,'server.json');await writeFile(config,JSON.stringify({library:[{id:'world-item-1369',collection:'World'},{id:'world-well-1368',collection:'World',assemblyMembers:['world-item-1368','world-item-1369']}]}));await writeFile(serverFile,JSON.stringify({url:'http://127.0.0.1:1234/',pid:42}));
 const result=await openLocalModelEditor('scenery:1369',{root:directory,config,serverFile,fetchImpl:async url=>{assert.equal(url.href,'http://127.0.0.1:1234/api/bootstrap');return Response.json({data:{app:'model-editor',pid:42}});},runImpl:async()=>assert.fail('The already-running tool should not restart')});assert.equal(result.url,'http://127.0.0.1:1234/?library=world-well-1368');
});
test('opening selected models needs the God editor capability and origin and cannot select arbitrary IDs',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'editor-link-'));let opened=[];const project=new PlacementProject({file:join(dir,'project.json'),backupDirectory:join(dir,'backups')}),route=createWorldEditor({enabled:true,project,catalogueLoader:async()=>[{key:'scenery:2700',kind:'scenery',id:2700,billboardAvailable:true},{key:'tile:918',kind:'tile',id:918,count:9430},{key:'wall:1025',kind:'wall',id:1025,count:3804}],openModel:async key=>{opened.push(key);return {url:modelEditorLibraryUrl('http://localhost:1234/',key)};}}),server=http.createServer(async(req,res)=>{if(!await route(req,res,new URL(req.url,'http://local'))){res.writeHead(404);res.end();}});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});});const base='http://127.0.0.1:'+server.address().port,page=await(await fetch(base+'/world-editor')).text(),capability=/capability:"([a-f0-9]{64})"/.exec(page)[1];
 const post=(data,headers={})=>fetch(base+'/local/world-editor/open-model',{method:'POST',headers:{Origin:base,'X-World-Editor':capability,'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
 assert.equal((await post({key:'scenery:2700'},{Origin:'http://evil.example'})).status,403);assert.equal((await post({key:'scenery:2700'},{'X-World-Editor':'x'})).status,403);assert.equal((await post({key:'scenery:9999'})).status,400);assert.equal((await post({key:'scenery:2700',path:'elsewhere'})).status,400);const response=await post({key:'scenery:2700'});assert.equal(response.status,200);assert.match((await response.json()).url,/world-item-2700/);assert.deepEqual(opened,['scenery:2700']);for(const key of ['tile:918','wall:1025']){const r=await post({key});assert.equal(r.status,200);assert.match((await r.json()).url,/library=world-item-/);}assert.deepEqual(opened,['scenery:2700','tile:918','wall:1025']);assert.deepEqual(project.state().document.entries,{});
 const unavailable=await fetch(base+'/local/world-editor/save',{method:'POST',headers:{Origin:base,'X-World-Editor':capability,'Content-Type':'application/json'},body:JSON.stringify({revision:project.state().revision,key:'scenery:2700',offset:[0,0,0],renderMode:'flat'})});assert.equal(unavailable.status,400);assert.match((await unavailable.json()).error,/source sprite pack/);
});
