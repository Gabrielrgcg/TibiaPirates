import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/instant-jump/browser'),directory=resolve(output,'saves');
await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
let browser,deadline;
const report={checks:[]},pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port,account='jump-review';
 const c=app.world.store.createCharacter(account,{name:'Jump Explorer',sex:'male'});
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 const ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});
 deadline=setTimeout(()=>void browser.close(),180000);
 await browser.navigate(base+'/');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));
 await browser.evaluate(`localStorage.setItem('pirates.world.camera','p45');import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.mountError=e.stack);true`);
 const wait=async expression=>{const end=Date.now()+90000;while(Date.now()<end){const error=await browser.evaluate('window.mountError');if(error)throw Error(error);if(await browser.evaluate(expression))return;await pause(200);}throw Error('Timed out: '+expression);};
 await wait('Boolean(window.qa?.controls)&&!document.querySelector(".world-loading")');
 const a=app.world.world.active(c.id),key=(type,extra={})=>browser.send('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32,...extra});
 for(const mode of ['p45','third']){
  if(mode==='third'){
   console.log('Preparing private 3D view');
   await browser.evaluate('document.querySelector("[data-view]").click();true');
   await wait('qa.renderer.perspectiveActive&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition&&qa.input.active');
  }
  console.log(mode+': real Space press / hold / release');
  await browser.evaluate('document.activeElement?.blur();qa.renderer.canvas.focus();true');
  await wait('qa.input.active');
  assert.equal(await browser.evaluate('Boolean(document.activeElement.closest("input,textarea,select"))'),false);
  const prior=a.jump?.id,hp=a.hp;
  await key('keyDown');
  await browser.wait(()=>Boolean(a.flight&&a.input.jump));
  assert.equal(a.jump.height,1.2);assert.notEqual(a.jump.id,prior);
  const id=a.jump.id;
  await browser.screenshot(mode+'-instant-jump');
  await browser.wait(()=>Boolean(a.terrainSupport&&!a.flight));
  await key('keyDown',{autoRepeat:true});await pause(500);
  assert.equal(a.jump.id,id);assert.equal(a.hp,hp);assert.equal(a.flight,null);
  await key('keyUp');await pause(150);assert.equal(a.jump.id,id);
  await key('keyDown');await browser.wait(()=>Boolean(a.flight&&a.jump.id!==id));
  await key('keyUp');await browser.wait(()=>Boolean(a.terrainSupport&&!a.flight));
  await browser.evaluate('document.querySelector(".world-chat input").focus();true');
  const chatId=a.jump.id;await key('keyDown');await key('keyUp');await pause(200);assert.equal(a.jump.id,chatId);
  report.checks.push({mode,height:1.2,pressLaunch:true,heldDoesNotRepeat:true,releaseDoesNotLaunch:true,newPressLaunches:true,chatDoesNotJump:true});
 }
 await browser.evaluate('qa.controls.settings();true');
 assert.equal(await browser.evaluate('document.querySelector(".world-bindings").textContent.includes("Charged jump")'),false);
 await browser.screenshot('instant-jump-controls');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(report.errors,[]);report.passed=true;
 console.log('Instant jump browser checks passed: '+output);
}catch(error){report.error=error.stack;throw error;}
finally{
 clearTimeout(deadline);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
 try{await browser?.close();}finally{await app.close();}
 if(browser){const profile=resolve(browser.profile);assert.ok(profile.startsWith(output+sep));await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
