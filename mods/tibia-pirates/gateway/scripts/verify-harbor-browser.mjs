import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createFishingServer} from '../../fishing/server.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/pirates-harbor-review');await mkdir(output,{recursive:true});
const app=createFishingServer(),original=app.server.listeners('request')[0];
let browser,startRequests=0,rejectDeparture=true;
const report={checks:[],errors:[]};
app.server.removeAllListeners('request');
app.server.on('request',async(req,res)=>{
 if(req.url==='/review'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,section{margin:0;width:100%;height:100%;overflow:hidden}section[hidden]{display:none}</style><section id="captain"></section><section id="mate" hidden></section><script type="module" src="/review.mjs"></script>');return;}
 if(req.url==='/review.mjs'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end("import {mountFishing} from '/modules/fishing/src/client.mjs';window.mountFishing=mountFishing;window.captain=await mountFishing({element:document.querySelector('#captain'),name:'Captain'});");return;}
 if(req.url==='/api/start'){
  startRequests++;await new Promise(r=>setTimeout(r,250));
  // Reproduce the older running server: the captain must already be ready, too.
  const room=[...app.rooms.values()][0];
  if(room.match.crew.some(a=>!a.bot&&!room.ready.has(a.playerId))){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Every human must be ready.'}));return;}
  if(rejectDeparture){rejectDeparture=false;res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Harbor connection interrupted. Your loadout is saved. Cast off again.'}));return;}
 }
 original(req,res);
});
try{
 const address=await app.listen(0);browser=await reviewBrowser(output);
 const wait=e=>browser.wait(()=>browser.evaluate(e));
 async function click(selector){
  await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&e.checkVisibility()&&!e.disabled;})()`);
  const p=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))};})()`);
  assert.ok(p.hit,'Covered control: '+selector);
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1});
 }
 await browser.navigate('http://127.0.0.1:'+address.port+'/review');await wait("window.captain?.state?.phase==='harbor'");await browser.evaluate('document.fonts.ready');
 const code=[...app.rooms.values()][0].code;
 await browser.send('Network.clearBrowserCookies');
 await browser.evaluate(`(async()=>{window.mate=await mountFishing({element:document.querySelector('#mate'),name:'Mira',roomCode:${JSON.stringify(code)}});})()`);
 await wait("document.querySelector('#captain [data-departure-instruction]').textContent.includes('Mira')");
 await browser.evaluate('document.fonts.ready');
 report.typography=await browser.evaluate("(()=>{const e=document.querySelector('#captain [data-tab=pirate]');return{font:getComputedStyle(e).font,matched:[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules].filter(rule=>rule.selectorText&&e.matches(rule.selectorText)&&rule.style.fontSize).map(rule=>({href:sheet.href,selector:rule.selectorText,style:rule.style.cssText})))}})()");
 assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#captain [data-tab=pirate]')).fontSize"),'20px');
 assert.ok(await browser.evaluate("document.fonts.check(\"700 20px 'Pirates Harbor'\")"));
 assert.ok(await browser.evaluate("document.querySelector('#captain [data-action=start]').disabled"));
 assert.ok(await browser.evaluate("document.querySelector('#captain [data-action=ready]').checkVisibility()"));
 await browser.screenshot('captain-waiting');report.checks.push('captain sees named waiting crewmate and Ready action');
 await browser.evaluate("document.querySelector('#captain').hidden=true;document.querySelector('#mate').hidden=false");
 for(const [width,height]of [[1366,768],[390,844]]){
  await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
  assert.equal(await browser.evaluate("!!document.querySelector('#mate [data-action=start]')"),false);
  assert.ok(await browser.evaluate("(()=>{const r=document.querySelector('#mate [data-action=ready]').getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight;})()"));
  await browser.screenshot('crewmate-ready-'+width);
 }
 for(const tab of ['shop','crew','journal','pirate']){
  await click('#mate [data-tab='+tab+']');
  assert.ok(await browser.evaluate("document.querySelector('#mate [data-action=ready]').checkVisibility()"));
  if(tab==='crew')assert.ok(await browser.evaluate("document.querySelector('#mate [data-action=copy-code]').checkVisibility()"));
 }
 report.checks.push('Ready remains visible in every preparation section','mobile invitation code and Copy remain reachable');
 await click('#mate [data-action=ready]');await wait("document.querySelector('#mate [data-action=ready]').getAttribute('aria-pressed')==='true'");
 await click('#mate [data-harbor-content] [data-action=hero]');await click('#mate [data-hero=quartermaster]');await click('#mate [data-confirm-hero]');
 await wait("document.querySelector('#mate [data-action=ready]').getAttribute('aria-pressed')==='false'");report.checks.push('loadout edit clears readiness visibly');
 await click('#mate [data-harbor-content] [data-action=hero]');await browser.evaluate("(()=>{const select=document.querySelector('#mate [data-utility]');select.value='glasses';select.dispatchEvent(new Event('change',{bubbles:true}));})()");await click('#mate [data-confirm-hero]');
 await wait("!document.querySelector('#mate .naval-heroes[open]')&&mate.state.crew.find(a=>a.name==='Mira').heroLoadout.itemId==='glasses'");
 assert.match(await browser.evaluate("document.querySelector('#mate .dw-loadout-summary').textContent"),/Navigator glasses/);report.checks.push('saved utility updates without changing hero or readiness');
 await click('#mate [data-action=ready]');await wait("!document.querySelector('#captain [data-action=start]').disabled");
 await browser.evaluate("document.querySelector('#mate').hidden=true;document.querySelector('#captain').hidden=false");
 await click('#captain [data-action=start]');
 assert.ok(await browser.evaluate("document.querySelector('#captain [data-action=start]').disabled&&document.querySelector('#captain [data-action=ready]').disabled"));
 await wait("!document.querySelector('#captain [data-departure-feedback]').hidden");
 assert.match(await browser.evaluate("document.querySelector('#captain [data-departure-feedback]').textContent"),/loadout is saved/);
 assert.equal(startRequests,1);assert.equal(await browser.evaluate('captain.state.phase'),'harbor');
 await browser.screenshot('departure-error-mobile');report.checks.push('departure progress, duplicate prevention and actionable inline error');
 await click('#captain [data-action=start]');await wait("captain.state.phase==='live'&&mate.state.phase==='live'");
 assert.equal(startRequests,2);report.checks.push('single action confirms captain readiness on legacy server contract','both humans board once');
 await browser.evaluate('captain.dispose();mate.dispose()');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);
 console.log(JSON.stringify({passed:true,checks:report.checks.length,startRequests,output}));
}catch(error){report.failure=error.stack;if(browser){await browser.screenshot('failure').catch(()=>{});report.ui=await browser.evaluate('document.body.innerText.slice(-2500)').catch(()=>null);}throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
