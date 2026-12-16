import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
if(!process.env.NAVAL_BROWSER){console.log('SKIP: Set NAVAL_BROWSER to an installed Chromium executable.');process.exit(0);}
const output=resolve(process.argv[2]??'build/rotated-scenery-review'),directory=resolve(process.env.SCENERY_DIRECTORY??'assets/map/mainland');await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory:resolve(output,'saves'),mainland:loadMainland({enabled:true,directory}),worldAtlasDirectory:directory,worldEnabled:false}),report={};let browser,deadline;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0);browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});deadline=setTimeout(()=>void browser.close(),8*60000);await browser.send('Network.enable');await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:"window.addEventListener('pirates:world-editor-ready',e=>window.qa=e.detail,{once:true});"});await browser.navigate('http://127.0.0.1:'+port+'/world-editor#x=230&y=367&z=3.06');
 await browser.wait(()=>browser.evaluate('Boolean(window.qa?.world.scenery.index)'));await browser.evaluate("document.querySelector('[data-floor]').value=6;qa.flight.pitch=.05;qa.flight.yaw=0;true");await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:500,y:400,deltaX:0,deltaY:-600});await browser.wait(()=>browser.evaluate('qa.world.stats.pendingChunks===0&&qa.world.scenery.readyNear(qa.camera.position)&&qa.world.scenery.chunks.filter(m=>[1650,1651,1652,1653].includes(m.userData.itemId)).length>=2'));await pause(500);
 report.room=await browser.evaluate('({stats:qa.world.stats,pendingEdits:qa.pending,furniture:qa.world.scenery.chunks.filter(m=>[1650,1651,1652,1653].includes(m.userData.itemId)).map(m=>({id:m.userData.itemId,instances:m.count,paint:Boolean(m.material.map&&m.material.emissiveMap)}))})');assert(report.room.furniture.length>=2,'Room must contain more than one chair facing');assert(report.room.furniture.every(m=>m.paint));assert.equal(report.room.pendingEdits,0);assert.equal(report.room.stats.error,null);assert.equal(report.room.stats.scenery.error,null);assert(report.room.stats.scenery.bytes<=8*1048576);assert(report.room.stats.scenery.textureBytes<=24*1048576);await browser.screenshot('room-textures');
 await browser.evaluate('qa.flight.yaw+=Math.PI/2;true');await pause(500);await browser.screenshot('room-textures-turned');
 await browser.evaluate('qa.dispose();true');report.release=await browser.evaluate('({stats:qa.world.stats,lost:qa.renderer.getContext().isContextLost(),pending:qa.pending})');assert.equal(report.release.stats.scenery.bytes,0);assert.equal(report.release.stats.scenery.textureBytes,0);assert.equal(report.release.lost,true);assert.equal(report.release.pending,0);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params);report.failedResources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>e.params.response.url);assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResources,[]);report.passed=true;
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);await browser?.screenshot('failure').catch(()=>{});}
finally{clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
