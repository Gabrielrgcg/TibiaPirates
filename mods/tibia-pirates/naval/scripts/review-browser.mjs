import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

async function connection(url,timeoutMs){
 const ws=new WebSocket(url),pending=new Map(),events=[];let sequence=0;
 await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
 ws.onmessage=e=>{const message=JSON.parse(e.data);if(message.id){const request=pending.get(message.id);pending.delete(message.id);if(request){clearTimeout(request.timer);message.error?request.reject(Error(JSON.stringify(message.error))):request.resolve(message.result);}}else events.push(message);};
 ws.onclose=()=>{for(const request of pending.values()){clearTimeout(request.timer);request.reject(Error('Browser debug connection closed'));}pending.clear();};
 return {events,close:()=>ws.close(),send:(method,params={})=>new Promise((resolve,reject)=>{if(ws.readyState!==WebSocket.OPEN){reject(Error('Browser debug connection is closed'));return;}const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Browser command timed out: '+method));},timeoutMs);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));})};
}

/** Isolated Chromium context: startup/account pages cannot become the test target. */
export async function reviewBrowser(folder,{args=[],profileDirectory,commandTimeoutMs=45000}={}){
 if(!Number.isFinite(commandTimeoutMs)||commandTimeoutMs<1000||commandTimeoutMs>180000)throw Error('Browser command timeout must be between 1 and 180 seconds.');
 const executable=process.env.NAVAL_BROWSER;if(!executable)throw Error('Set NAVAL_BROWSER to an installed Chromium executable.');
 const profile=profileDirectory?resolve(profileDirectory):resolve(folder,'browser-'+Date.now());await mkdir(profile,{recursive:true});
 const browserProcess=spawn(executable,['--headless=new','--disable-sync','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--disable-background-networking',...(process.platform==='win32'&&/msedge\.exe$/i.test(executable)?['--edge-skip-compat-layer-relaunch']:[]),...args,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
 let startupError='',spawnError;browserProcess.stderr.on('data',data=>{startupError=(startupError+data).slice(-4096);});browserProcess.on('error',error=>{spawnError=error;});
 const wait=async predicate=>{for(let n=0;n<200;n++){if(spawnError)throw spawnError;if(browserProcess.exitCode!==null)throw Error(`Browser exited ${browserProcess.exitCode}: ${startupError}`);if(await predicate())return;await new Promise(r=>setTimeout(r,200));}throw Error('Browser readiness timeout: '+startupError);};
 let port,host,page;
 const close=async()=>{try{if(host)await Promise.race([host.send('Browser.close').catch(()=>{}),new Promise(r=>setTimeout(r,1500))]);else browserProcess.kill();}finally{page?.close();host?.close();browserProcess.unref();}};
 try{
  await wait(async()=>{try{port=/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(startupError)?.[1]??String(await readFile(resolve(profile,'DevToolsActivePort'))).split('\n')[0];return (await fetch('http://127.0.0.1:'+port+'/json/version')).ok;}catch{return false;}});
  const version=await(await fetch('http://127.0.0.1:'+port+'/json/version')).json();host=await connection(version.webSocketDebuggerUrl,commandTimeoutMs);
  const {browserContextId}=await host.send('Target.createBrowserContext',{disposeOnDetach:true});
  const {targetId}=await host.send('Target.createTarget',{url:'about:blank',browserContextId});let target;
  await wait(async()=>{target=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.id===targetId);return Boolean(target);});
  page=await connection(target.webSocketDebuggerUrl,commandTimeoutMs);
  const send=async(method,params={})=>{if(method.startsWith('Input.'))await page.send('Page.bringToFront');return page.send(method,params);};
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,timeout:120000});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  await send('Runtime.enable');await send('Page.enable');await send('Page.bringToFront');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  return {send,evaluate,wait,events:page.events,profile,close,
   async navigate(url){await send('Page.navigate',{url});},
   async screenshot(name){const r=await send('Page.captureScreenshot',{format:'png'});await writeFile(resolve(folder,name+'.png'),Buffer.from(r.data,'base64'));}
  };
 }catch(error){await close();throw error;}
}
