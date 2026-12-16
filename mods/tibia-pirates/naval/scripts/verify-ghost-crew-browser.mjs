import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';

const executable=process.env.NAVAL_BROWSER;
if(!executable)throw Error('Set NAVAL_BROWSER to a local Chromium executable.');
const folder=resolve('build/ghost-enemy-review'),profile=resolve(folder,'browser-'+Date.now());await mkdir(folder,{recursive:true});
const app=createShipWarsServer({pirateAssets:new URL('../assets/pirates/',import.meta.url)}),address=await app.listen(0),url='http://127.0.0.1:'+address.port;
const browser=spawn(executable,['--headless=new','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--disable-background-networking','about:blank'],{windowsHide:true,stdio:'ignore'});
let ws,seq=0;const pending=new Map(),events=[];
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,timeout:180000});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const wait=async predicate=>{for(let i=0;i<150;i++){if(await predicate())return;await new Promise(r=>setTimeout(r,200));}throw Error('Browser readiness timeout');};
try{
 let port;await wait(async()=>{try{[port]=String(await readFile(resolve(profile,'DevToolsActivePort'))).split('\n');return true;}catch{return false;}});
 const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else events.push(m);};
 await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url});await wait(()=>evaluate('Boolean(document.querySelector("[data-hero=corsair]"))'));
 await evaluate('document.querySelector("[data-hero=corsair]").click()');
 await wait(()=>evaluate('(async()=>{const m=await import("/web/app.mjs");return Boolean(m.game);})()'));
 const session=await evaluate('(async()=>{window.game=(await import("/web/app.mjs")).game;return {enemies:game.state.crew.filter(a=>a.enemyType).map(a=>a.enemyType),friendly:game.state.crew.filter(a=>a.team===game.session.team).map(a=>a.enemyType),assets:game.renderer.outfitPainter.library.assets.size};})()');
 if(session.enemies.length!==5||session.friendly.some(Boolean)||session.assets!==10)throw Error(JSON.stringify(session));
 for(const mode of ['p45','third','first']){await evaluate('document.querySelector("[data-camera='+mode+']").click()');await wait(()=>evaluate('game.renderer.cameraController.mode==='+JSON.stringify(mode)));await new Promise(r=>setTimeout(r,600));const shot=await send('Page.captureScreenshot',{format:'png'});await writeFile(resolve(folder,'game-'+mode+'.png'),Buffer.from(shot.data,'base64'));}
 const validation=await evaluate(`(async()=>{
  game.dispose();document.body.innerHTML='<h1>Ghost crew · calibrated player scale</h1><div id="sprites" style="display:flex"></div>';document.body.style='margin:20px;background:#71808b;color:white;font:18px sans-serif';
  const {HeroModelLibrary}=await import('/src/hero-models.mjs'),{HeroAppearancePainter}=await import('/src/hero-appearance.mjs'),{GHOST_CREW}=await import('/src/ghost-crew.mjs');
  const library=new HeroModelLibrary({enemies:true});for(const id of ['corsair',...GHOST_CREW.map(e=>e.id)])await library.prepare(id);const painter=new HeroAppearancePainter(library),size=painter.raster.size,report=[];
  for(const id of ['corsair',...GHOST_CREW.map(e=>e.id)]){
   const actor={id,heroId:'corsair',bot:id!=='corsair',enemyType:id,facing:0},entry=painter.entry(actor),instance=entry.instance;
   const sample=(clip,time,direction)=>{instance.update=()=>{instance.mixer.stopAllAction();for(const r of instance.rest){r.bone.position.copy(r.position);r.bone.quaternion.copy(r.quaternion);r.bone.scale.copy(r.scale);}if(clip){const a=instance.actions.get(clip);a.reset().play();instance.mixer.setTime(time);}instance.animator.clip=clip;instance.animator.time=time;instance.root.updateMatrixWorld(true);instance.mesh.skeleton.update();};actor.facing=direction*Math.PI/4;entry.key=null;return painter.image(actor,0);};
   let margin=size,frames=0;for(const clip of [null,...library.assets.get(id).clips]){const count=clip?Math.ceil(clip.duration*12):1;for(let d=0;d<8;d++)for(let f=0;f<count;f++){const image=sample(clip?.name??null,f/12,d),p=image.getContext('2d').getImageData(0,0,size,size).data;let visible=0;for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(p[(y*size+x)*4+3]){visible++;margin=Math.min(margin,x,y,size-1-x,size-1-y);}if(!visible)throw Error('Empty '+id);frames++;}await new Promise(r=>setTimeout(r,0));}
   if(margin<1)throw Error('Clipped '+id+' margin '+margin);
   const article=document.createElement('span');article.style='display:inline-block;text-align:center';article.textContent=id;article.append(document.createElement('br'));const c=document.createElement('canvas');c.width=c.height=size;c.style='width:224px;height:224px;image-rendering:pixelated';c.getContext('2d').drawImage(sample(null,0,-2),0,0);article.append(c);document.querySelector('#sprites').append(article);report.push({id,frames,margin});
  }window.reviewPainter=painter;return report;
 })()`);
 const screenshot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(resolve(folder,'calibrated-crew.png'),Buffer.from(screenshot.data,'base64'));
 const errors=events.filter(e=>e.method==='Runtime.exceptionThrown');if(errors.length)throw Error(JSON.stringify(errors));
 const report={session,validation,errors:0,passed:true};await writeFile(resolve(folder,'validation.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{if(ws){await Promise.race([send('Browser.close').catch(()=>{}),new Promise(r=>setTimeout(r,1500))]);ws.close();}else browser.kill();await app.close();}
