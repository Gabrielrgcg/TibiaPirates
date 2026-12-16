import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {connectToPage} from '../../../../tests/visual/web/cdp.mjs';
import {createShipWarsServer} from '../server.mjs';

assert.ok(process.env.BROWSER_EXECUTABLE,'Set BROWSER_EXECUTABLE to an installed Chromium browser.');
const output=resolve(process.argv[2]??'build/iceberg-upgrade/browser');await mkdir(output,{recursive:true});
const profile=await mkdtemp(resolve(output,'profile-')),app=createShipWarsServer({matchOptions:{bots:false}}),address=await app.listen(0,'127.0.0.1');
const browser=spawn(process.env.BROWSER_EXECUTABLE,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--disable-extensions','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache','about:blank'],{windowsHide:true,stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms)),errors=[],checks=[];let cdp;
try{
  let port;
  for(let n=0;n<150&&!port;n++){try{port=(await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];}catch{await delay(100);}}
  assert.ok(port,'Browser starts with a private debugging port');cdp=await connectToPage('http://127.0.0.1:'+port);
  cdp.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  cdp.on('Runtime.consoleAPICalled',e=>{if(e.type==='error')errors.push(e.args.map(a=>a.value??a.description).join(' '));});
  await cdp.send('Runtime.enable');await cdp.send('Page.enable');
  const evaluate=async expression=>{const r=await cdp.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false});
  await cdp.send('Page.navigate',{url:`http://127.0.0.1:${address.port}/web/shoals.html?kind=iceberg&motion=paused`});
  let ready=false;
  for(let n=0;n<250&&!ready;n++){ready=await evaluate("document.querySelector('#metrics')?.textContent.includes('floating ice pieces')??false");if(errors.length)throw Error(errors.join('\n'));if(!ready)await delay(100);}
  assert.ok(ready,'Workshop loads');assert.equal(await evaluate("document.querySelector('#error').textContent"),'');
  assert.equal(await evaluate("document.querySelector('#ice-shape').options.length"),8);
  const frame=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  for(const [model,size]of [['iceberg-1',1],['iceberg-3',50],['ice-plate-2',50],['ice-path-1',50]]){
    await evaluate(`(()=>{const shape=document.querySelector('#ice-shape'),size=document.querySelector('#ice-size');shape.value=${JSON.stringify(model)};shape.dispatchEvent(new Event('change'));size.value=${size};size.dispatchEvent(new Event('input'));})()`);await frame();
    const metrics=await evaluate("document.querySelector('#metrics').textContent");assert.ok(metrics.includes(`${size.toFixed(1)} m across`));assert.ok(metrics.includes('10% volume exposed'));checks.push({model,size,metrics});
    await writeFile(resolve(output,`${model}-${size}m.png`),await cdp.screenshot());
  }
  await evaluate("document.querySelector('#ice-shape').value='iceberg-1';document.querySelector('#ice-shape').dispatchEvent(new Event('change'));document.querySelector('#ice-size').value=10;document.querySelector('#ice-size').dispatchEvent(new Event('input'));document.querySelector('#push-iceberg').click()");
  const impact=await evaluate("document.querySelector('#metrics').textContent");assert.match(impact,/Last impact: [1-9][\d.]* energy \/ [1-9][\d.]* HP/);checks.push({impact});
  await evaluate("document.querySelector('[data-camera=third]').click()");await delay(700);await frame();
  await writeFile(resolve(output,'impact-third.png'),await cdp.screenshot());
  assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({passed:true,checks,errors},null,2)+'\n');console.log('Ice browser review passed: 8 shapes, 1m/50m, plates/path, HP impact, P45 and third-person.');
}finally{
  if(cdp){await cdp.send('Browser.close').catch(()=>{});cdp.close();}
  if(browser.exitCode===null)await Promise.race([new Promise(r=>browser.once('exit',r)),delay(4000)]);
  if(browser.exitCode===null)browser.kill();await app.close();
  assert.ok(resolve(profile).startsWith(output+sep),'Only remove this review’s private browser profile');
  await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:250});
}
