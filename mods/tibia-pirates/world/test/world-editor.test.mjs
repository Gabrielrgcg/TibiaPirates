import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {resolve} from 'node:path';
import {createWorldEditor} from '../../local/world-editor.mjs';import {PlacementProject} from '../../local/placement-project.mjs';
test('local authoring requires loopback, same origin and a separate capability, and rejects stale or forged edits',async t=>{
 assert.equal(createWorldEditor(),null);
 const directory=await mkdtemp(resolve(tmpdir(),'pirates-editor-')),project=new PlacementProject({file:resolve(directory,'placements.json'),backupDirectory:resolve(directory,'backups')}),route=createWorldEditor({enabled:true,project,catalogueLoader:async()=>[{key:'wall:1026',kind:'wall',id:1026,name:'wall',count:2}]});
 const server=http.createServer(async(req,res)=>{if(!await route(req,res,new URL(req.url,'http://local'))){res.writeHead(404);res.end();}});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(directory,{recursive:true,force:true});});const base='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(base+'/world-editor',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 const hostileHost=await new Promise((ok,no)=>{http.get(base+'/world-editor',{headers:{Host:'evil.example'}},res=>{res.resume();ok(res.statusCode);}).on('error',no);});assert.equal(hostileHost,403);
 const page=await(await fetch(base+'/world-editor')).text(),capability=/capability:"([a-f0-9]{64})"/.exec(page)[1],headers={'X-World-Editor':capability};
 assert.equal((await fetch(base+'/local/world-editor/state')).status,403);const initial=await(await fetch(base+'/local/world-editor/state',{headers})).json();assert.equal(initial.models[0].count,2);
 const edit={revision:initial.revision,key:'wall:1026',offset:[.25,0,0]},post=(body,extra={})=>fetch(base+'/local/world-editor/save',{method:'POST',headers:{...headers,Origin:base,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
 assert.equal((await post(edit,{Origin:'http://evil.example'})).status,403);assert.equal((await post(edit,{'X-World-Editor':'x'.repeat(64)})).status,403);
 assert.equal((await post({...edit,path:'elsewhere'})).status,400);assert.equal((await post({...edit,key:'wall:777'})).status,400);assert.equal((await post({...edit,offset:[100,0,0]})).status,400);
 const saved=await post(edit);assert.equal(saved.status,200);assert.equal((await saved.json()).document.entries['wall:1026'][0],.25);assert.equal((await post(edit)).status,409);
 assert.equal((await post({...edit,extra:'x'.repeat(3000)})).status,413);assert.deepEqual(project.state(true).document.entries,{'wall:1026':[.25,0,0]});
});
