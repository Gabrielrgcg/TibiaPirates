import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {BountyStore} from '../../naval/src/bounty-store.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/atlas-ui/port');await mkdir(output,{recursive:true});
const directory=await mkdtemp(resolve(output,'save-')),app=await createPiratesDev({directory}),ledger=new BountyStore(resolve(directory,'campaign.sqlite'));let browser;
const report={checks:[]};
try{
 const address=await app.listen(0);browser=await reviewBrowser(output);const base='http://127.0.0.1:'+address.port;
 const wait=expression=>browser.wait(()=>browser.evaluate(expression));
 async function click(selector){await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&!e.disabled&&!e.closest('[hidden]')&&(!e.closest('[inert]')||!!e.closest('dialog[open]'))&&e.checkVisibility();})()`);const point=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))};})()`);assert.ok(point.hit,'Covered control: '+selector);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1});}
 async function text(label){const selector=await browser.evaluate(`(()=>{const scope=document.querySelector('dialog[open]')??document,list=[...scope.querySelectorAll('button')],e=list.find(e=>e.textContent.trim()===${JSON.stringify(label)}&&e.checkVisibility());if(!e)return null;e.dataset.portClick='target';return '[data-port-click=target]';})()`);assert.ok(selector,'Missing '+label);await click(selector);await browser.evaluate("document.querySelector('[data-port-click=target]')?.removeAttribute('data-port-click')");}
 await browser.navigate(base+'/solo');await click('#board');await click('[data-slot="1"]');await wait("Boolean(document.querySelector('.cp-main-actions'))");
 const row=ledger.db.prepare('SELECT identity,id FROM bounty_campaigns WHERE slot=1').get();const initial=ledger.loadCampaign(row.identity,row.id);assert.equal(initial.gold,1500);
 await text('Hire Crew →');await click('[data-hire=corsair]');await wait("Boolean(document.querySelector('select[aria-label=\"Pirate Corsair job\"]'))");
 await browser.evaluate("(()=>{const select=document.querySelector('select[aria-label=\"Pirate Corsair job\"]');select.value='helm';select.dispatchEvent(new Event('change',{bubbles:true}));})()");await wait("!document.querySelector('.cp-crew').inert");
 assert.equal(ledger.loadCampaign(row.identity,row.id).crew[0].job,'helm');await text('← Return to port');await text('Pirate & loadout →');await wait("Boolean(document.querySelector('.naval-heroes[open]'))");await click('.naval-heroes[open] [data-hero=quartermaster]');await click('[data-confirm-hero]');await wait("!document.querySelector('.naval-heroes[open]')");
 await text('Shipyard →');await wait("document.querySelector('.cp-yard-size')?.textContent.startsWith('7 × 5')");const before=ledger.loadCampaign(row.identity,row.id);
 await click('[data-expand=length]');await wait("document.querySelector('.cp-yard-size')?.textContent.startsWith('8 × 5')");assert.deepEqual(ledger.loadCampaign(row.identity,row.id),before,'draft must not spend yet');
 await click('[data-discard]');await wait("Boolean(document.querySelector('.cp-confirm[open]'))");await text('Keep editing');assert.ok(await browser.evaluate("Boolean(document.querySelector('.cp-yard'))"));
 await click('[data-discard]');await text('Discard changes');await wait("Boolean(document.querySelector('.cp-harbor'))");assert.deepEqual(ledger.loadCampaign(row.identity,row.id),before,'discard preserves gold and ship');
 await text('Shipyard →');await click('[data-expand=length]');await click('.cp-yard [data-close]');await wait("Boolean(document.querySelector('.cp-harbor'))");const saved=ledger.loadCampaign(row.identity,row.id);assert.equal(saved.boat.length,8);assert.ok(saved.gold<before.gold);assert.equal(saved.crew.length,1);await browser.screenshot('saved-port');
 await text('Choose act →');await click('[data-act="5"]');assert.equal(await browser.evaluate("document.querySelector('.atlas-launch').disabled"),true);await click('.atlas-close');
 await text('← Saved campaigns');await text('New campaign');await click('[data-slot="1"]');await wait("Boolean(document.querySelector('.cp-confirm[open]'))");await text('Cancel');assert.deepEqual(ledger.loadCampaign(row.identity,row.id),saved,'cancel replacement preserves progress');
 await click('.bc-exit');await wait("document.querySelector('h1')?.textContent==='Tibia Pirates'");
 report.checks=['ordinary campaign creation','paid hire and job assignment','port hero save','local shipyard draft','keep editing','discard without spending','atomic ship save','locked act','cancel save replacement','return to Pirates'];
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify({passed:true,checks:report.checks.length,output}));
}catch(error){report.failure=error.stack;await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();ledger.close();}
