import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {importOutfitModels} from '../scripts/import-outfit-models.mjs';
import {OUTFIT_MODELS} from '../src/outfit-catalog.mjs';
import {serveOutfitAsset} from '../src/outfit-assets.mjs';

test('template import is complete, repeatable, preserves masters and backs up replaced runtime data',async t=>{
 const root=await mkdtemp(join(tmpdir(),'outfit-import-'));t.after(()=>rm(root,{recursive:true,force:true}));const templates=join(root,'templates'),directory=join(root,'active');await mkdir(templates);
 for(const o of Object.values(OUTFIT_MODELS))await writeFile(join(templates,o.template),JSON.stringify({format:'model-editor',version:1,model:{wardrobe:{outfitId:o.family+'-'+o.sex,addons:{}},scene:{rig:{nodes:[{id:'Hips',parts:['shirt']}]},parts:[{id:'shirt',name:'Tunic',kind:'Cube',color:0xff341306}]}},clips:[]}));
 const source=await readFile(join(templates,OUTFIT_MODELS[128].template));const first=await importOutfitModels(templates,{directory});assert.equal(first.outfits.length,48);
 const before=await readFile(join(directory,'128.json'));await importOutfitModels(templates,{directory});assert.deepEqual(await readFile(join(directory,'128.json')),before);assert.deepEqual(await readFile(join(templates,OUTFIT_MODELS[128].template)),source);
 const edited=JSON.parse(source);edited.model.scene.parts[0].name='Edited Tunic';await writeFile(join(templates,OUTFIT_MODELS[128].template),JSON.stringify(edited));await importOutfitModels(templates,{directory});assert.equal((await readdir(join(directory,'backups'))).length,1);
 const active=await readFile(join(directory,'128.json'));await writeFile(join(templates,OUTFIT_MODELS[136].template),'{}');await assert.rejects(importOutfitModels(templates,{directory}),/Invalid outfit/);assert.deepEqual(await readFile(join(directory,'128.json')),active);
});
test('model HTTP serving supports GET/HEAD and cannot expose provenance or arbitrary source files',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'outfit-http-'));t.after(()=>rm(directory,{recursive:true,force:true}));const bytes=JSON.stringify({model:'fixture'});await writeFile(join(directory,'128.json'),bytes);
 const server=createServer(async(req,res)=>{if(!await serveOutfitAsset(req,res,new URL(req.url,'http://localhost').pathname,pathToFileURL(directory+'/'))){res.writeHead(404);res.end();}});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>{server.closeAllConnections();server.close(ok);}));const base='http://127.0.0.1:'+server.address().port;
 for(const prefix of ['/assets/outfits/','/naval/assets/outfits/','/modules/naval/assets/outfits/']){const r=await fetch(base+prefix+'128.json');assert.equal(r.status,200);assert.equal(await r.text(),bytes);assert.equal(r.headers.get('content-type'),'application/json');const head=await fetch(base+prefix+'128.json',{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);}
 await writeFile(join(directory,'128.glb'),'rigged fixture');for(const prefix of ['/assets/outfits/','/naval/assets/outfits/','/modules/naval/assets/outfits/']){const r=await fetch(base+prefix+'128.glb');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'model/gltf-binary');assert.equal(await r.text(),'rigged fixture');const head=await fetch(base+prefix+'128.glb',{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);}
 for(const name of ['136.glb','0128.glb','rigged-provenance.json'])assert.equal((await fetch(base+'/assets/outfits/'+name)).status,404);
 for(const name of ['provenance.json','9999.json','0128.json'])assert.equal((await fetch(base+'/assets/outfits/'+name)).status,404);
 assert.equal((await fetch(base+'/assets/outfits/128.json',{method:'POST'})).status,404);
});
