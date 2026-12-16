import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {modelEditorLibraryId} from './model-editor-assemblies.mjs';
import {loadNativeModelSource} from './native-model-source.mjs';
const run=promisify(execFile),unavailable=message=>Object.assign(Error(message),{status:503});

export function modelEditorLibraryUrl(base,key,settings){
 const id=modelEditorLibraryId(settings,key);
 const url=new URL(base);if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw unavailable('ModelEditor must use its local loopback address.');
 url.searchParams.set('library',id);return url.href;
}

/** Invoked only by an explicit, capability-authorized local editor action. */
export async function openLocalModelEditor(key,{root=process.env.MODEL_EDITOR_ROOT??resolve(import.meta.dirname,'../../../../ModelEditor'),config=resolve(root,'.local/settings.json'),serverFile=resolve(root,'.local/server.json'),fetchImpl=globalThis.fetch,runImpl=run,count}={}){
 let settings;try{settings=JSON.parse(await readFile(config,'utf8'));}catch{throw unavailable('Connect the local ModelEditor to the Tibia World library first.');}
 const id=modelEditorLibraryId(null,key);if(!settings.library?.some(e=>e.id===id)){const {ensureConnectedSpriteEntry}=await import(pathToFileURL(resolve(root,'core/library-link.mjs')).href);const itemId=Number(key.split(':')[1]);await ensureConnectedSpriteEntry({config,itemId,sourceLoader:async()=>({...await loadNativeModelSource(itemId),count})});settings=JSON.parse(await readFile(config,'utf8'));}
 modelEditorLibraryId(settings,key);
 const ready=async()=>{try{const server=JSON.parse(await readFile(serverFile,'utf8'));modelEditorLibraryUrl(server.url,key,settings);const r=await fetchImpl(new URL('api/bootstrap',server.url),{signal:AbortSignal.timeout(1500),redirect:'error'});if(!r.ok)return null;const data=(await r.json()).data;return data?.app==='model-editor'&&data.pid===server.pid?modelEditorLibraryUrl(server.url,key,settings):null;}catch{return null;}};
 let url=await ready();if(!url){try{await runImpl(process.execPath,[resolve(root,'tools/start.mjs'),'--no-open'],{cwd:root,windowsHide:true,timeout:10000,maxBuffer:65536});}catch{throw unavailable('ModelEditor could not start. Open its local launcher and retry.');}url=await ready();}
 if(!url)throw unavailable('ModelEditor is unavailable. Open its local launcher and retry.');return {url};
}
