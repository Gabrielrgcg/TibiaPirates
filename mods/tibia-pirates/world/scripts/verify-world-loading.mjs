import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {randomUUID} from 'node:crypto';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/world-loading-review/browser');await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now()),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true}),report={switches:[]};let browser,progress,deadline;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
 const login={account:'loadingreview',password:randomUUID()};
 const {accounts,store}=app.world;
 await accounts.create(login);const session=await accounts.login(login);
 store.createCharacter(accounts.authenticate(session.token).subject,{name:'Loading Mariner',sex:'male'});
 accounts.logout(session.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576','--media-cache-size=1']});
 deadline=setTimeout(()=>void browser.close(),5*60000);progress=setInterval(()=>console.log('World loading QA: '+(report.phase??'opening')),15000);
 await browser.send('Network.enable');await browser.navigate(base+'/');
 const wait=async expression=>{for(let i=0;i<600;i++){if(await browser.evaluate(expression))return;const error=await browser.evaluate('document.querySelector(".world-error")?.textContent??(window.qa?.renderer.cameraFailed?document.querySelector(".world-log").innerText:null)');if(error)throw Error(error);await pause(200);}throw Error('Timed out: '+expression);};await wait("Boolean(document.querySelector('.world-login'))");
 report.phase='cold entry with an interrupted asset read';
 await browser.evaluate(`window.qaShaderHistory=[];window.qaShaderHook=import('/pirates/modules/naval/src/scene-programs.mjs').then(({ScenePrograms})=>{const ready=ScenePrograms.prototype.ready;ScenePrograms.prototype.ready=function(...args){const count=this.compilations;const result=ready.apply(this,args);if(this.compilations!==count)qaShaderHistory.push({at:performance.now(),number:this.compilations,missing:this.missing});return result;};});true`);await browser.evaluate('qaShaderHook');
 await browser.evaluate(`localStorage.setItem('pirates.world.camera','third');window.qaStart=performance.now();window.qaFetch=fetch;window.qaInterrupted=0;window.qaLoadingPhases=[];window.qaSeenModes=[];window.fetch=async(...args)=>{if(String(args[0]).includes('/scenery/geometry.bin')&&!qaInterrupted++){throw new TypeError('Failed to fetch');}return qaFetch(...args);};window.qaWatch=setInterval(()=>{const stage=document.querySelector('[data-loading-stage]');if(stage&&!qaLoadingPhases.includes(stage.textContent))qaLoadingPhases.push(stage.textContent);},50);window.addEventListener('pirates:world-ready',e=>{window.qa=e.detail;clearInterval(qaWatch);window.qaEntryMs=performance.now()-qaStart;},{once:true});true`);
 await browser.evaluate("document.querySelector('[name=account]').value="+JSON.stringify(login.account)+";document.querySelector('[name=password]').value="+JSON.stringify(login.password)+";document.querySelector('.world-login form').requestSubmit();true");
 const enterButton="[...document.querySelectorAll('button')].find(b=>b.textContent==='Enter World'&&!b.disabled)";
 await wait("Boolean("+enterButton+")");
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*/world/web/client.mjs',requestStage:'Request'}]});
 await browser.evaluate(enterButton+".click();true");
 await browser.wait(()=>browser.events.some(e=>e.method==='Fetch.requestPaused'));
 const paused=browser.events.find(e=>e.method==='Fetch.requestPaused');
 assert.equal(app.world.world.crew.length,0,'waiting for the client download must not start the world session');
 await browser.send('Fetch.continueRequest',{requestId:paused.params.requestId});await browser.send('Fetch.disable');
 await wait('Boolean(window.qa)');
 report.entry=await browser.evaluate("({mode:qa.renderer.cameraController.mode,active:qa.renderer.perspectiveActive,ready:qa.renderer.perspective.firstWorldShown,ms:qaEntryMs,phases:qaLoadingPhases})");
 assert.equal(report.entry.mode,'aligned');assert(report.entry.active&&report.entry.ready);
 await wait('qaInterrupted>=2 && qa.renderer.perspective.coast.world.readyNear(qa.renderer.perspective.eye)');
 await browser.screenshot('02-entry-p45-3d');
 await browser.evaluate('window.heldView=qa.renderer.perspective;qa.renderer.canvas.focus();true');
 const tap=async key=>{await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:'Key'+key.toUpperCase()});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:'Key'+key.toUpperCase()});};
 report.phase='switching the model cameras';
 for(const mode of ['third','aligned','third','aligned']){
  if(report.switches.length===2)await browser.evaluate("document.querySelector('[data-view]').click();true");else await tap('c');await wait('qa.renderer.cameraController.mode==='+JSON.stringify(mode)+'&&!qa.renderer.cameraController.transition&&qa.renderer.perspectiveActive');
  const result=await browser.evaluate('({spriteRaster:Boolean(qa.renderer.outfitPainter.renderer||qa.renderer.equipment.renderer),mode:qa.renderer.cameraController.mode,sameContext:qa.renderer.perspective===heldView,contexts:qa.renderer.perspectiveLifecycle.creations,native:Boolean(qa.renderer.nativeCoastView)})');
  assert(result.sameContext&&!result.native&&!result.spriteRaster);assert.equal(result.contexts,1);report.switches.push(result);
  if(report.switches.length===1)await browser.screenshot('03-free-3d');
 }
 await tap('m');await wait('qa.renderer.overview');await tap('m');await wait('!qa.renderer.overview&&qa.renderer.perspectiveActive');
 report.nativeRequests=browser.events.filter(e=>e.method==='Network.requestWillBeSent').map(e=>e.params.request.url).filter(url=>/\/(?:native-coast-(?:view|loader)\.mjs|streamed-coast-view\.mjs|native-raster(?:-worker)?\.mjs|sectors\.bin|draw-order\.bin|floors\.bin)(?:[?#]|$)/.test(url));
 assert.deepEqual(report.nativeRequests,[]);
 await browser.evaluate('qa.dispose();true');await wait('heldView.disposed');report.release=await browser.evaluate('({bytes:heldView.coast.world.bytes,scenery:heldView.coast.world.scenery.stats,contextsLost:heldView.renderer.getContext().isContextLost()})');assert.equal(report.release.bytes,0);assert.equal(report.release.scenery.bytes,0);assert.equal(report.release.scenery.textureBytes,0);assert.equal(report.release.scenery.pendingBatches,false);assert(report.release.contextsLost);
 report.shaders=await browser.evaluate('qaShaderHistory');report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params);report.failedResources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>e.params.response.url);assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResources,[]);report.passed=true;
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);if(browser){report.shaders=await browser.evaluate('qaShaderHistory').catch(()=>null);report.body=await browser.evaluate('document.body.innerText').catch(()=>null);await browser.screenshot('failure').catch(()=>{});}}
finally{clearInterval(progress);clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
