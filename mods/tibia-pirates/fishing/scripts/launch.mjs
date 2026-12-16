import {spawn} from 'node:child_process';import {resolve} from 'node:path';import net from 'node:net';
const root=resolve(import.meta.dirname,'..');let port=Number(process.env.FISHING_PORT??8789);
if(!process.env.FISHING_PORT){for(;port<8800;port++){try{const r=await fetch(`http://127.0.0.1:${port}/api/status`,{signal:AbortSignal.timeout(250)});const status=await r.json();if(status.mode?.id==='fishing'&&!status.accountRequired)break;}catch{}const free=await new Promise(ok=>{const s=net.createServer();s.once('error',()=>ok(false));s.listen(port,'127.0.0.1',()=>s.close(()=>ok(true)));});if(free)break;}}
const url=`http://127.0.0.1:${port}`;
const ready=async()=>{try{const status=await(await fetch(url+'/api/status',{signal:AbortSignal.timeout(700)})).json();return status.mode?.id==='fishing'&&!status.accountRequired;}catch{return false;}};
if(!await ready()){const child=spawn(process.execPath,['server.mjs'],{cwd:root,detached:true,windowsHide:true,stdio:'ignore',env:{...process.env,FISHING_PORT:String(port)}});child.unref();for(let n=0;n<30&&!await ready();n++)await new Promise(ok=>setTimeout(ok,200));}
if(!await ready()){console.error('Could not start Deepwater. Run npm run fishing to see the error.');process.exitCode=1;}else{console.log('Deepwater ready: '+url);if(process.platform==='win32')spawn('cmd.exe',['/c','start','',url],{windowsHide:true,stdio:'ignore'}).unref();}
