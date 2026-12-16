import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {CareerStore} from '../src/career-store.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/fishing-harbor-exit/browser');await mkdir(output,{recursive:true});
const directory=await mkdtemp(resolve(output,'private-')),app=await createPiratesDev({directory}),browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE}),store=new CareerStore(resolve(directory,'fishing.sqlite')),report={checks:[]};
const wait=expression=>browser.wait(()=>browser.evaluate(expression));
async function click(selector){
 await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))&&!document.querySelector(${JSON.stringify(selector)}).disabled`);
 const point=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();if(!r.width||!r.height)throw Error('Hidden control: '+${JSON.stringify(selector)});return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
}
async function textClick(text,scope='body'){
 await browser.evaluate(`(()=>{document.querySelectorAll('[data-review-click]').forEach(e=>e.removeAttribute('data-review-click'));const e=[...document.querySelectorAll(${JSON.stringify(scope+' button')})].find(e=>e.textContent.trim()===${JSON.stringify(text)}&&!e.disabled);if(!e)throw Error('Missing button: '+${JSON.stringify(text)});e.dataset.reviewClick='';})()`);await click('[data-review-click]');
}
async function change(selector,value){await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
async function escape(){for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});}
async function menu(text){await click('.pirates-menu summary');await textClick(text,'.pirates-menu');}
const actor=()=>browser.evaluate('window.fishingReply.state.crew.find(a=>a.id===window.fishingSeat)');
try{
 await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('tibiacamp.naval-view.v1',JSON.stringify({quality:'low',adaptive:false}));}catch{}const request=window.fetch;window.fetch=async(...args)=>{const response=await request(...args);if(String(args[0]).includes('/fishing/api/')&&response.headers.get('Content-Type')?.includes('application/json')){const data=await response.clone().json().catch(()=>null);if(data?.state){window.fishingReply=data;if(data.seatId)window.fishingSeat=data.seatId;}}return response;};`});
 const address=await app.listen(0);await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Co-op expedition'&&!b.disabled)");
 await textClick('Co-op expedition');await wait("Boolean(document.querySelector('.naval-heroes[open]'))");await change('[data-utility]','net');await click('[data-hero=marauder]');await wait("document.querySelector('.dw')?.dataset.phase==='live'");
 const first=await browser.evaluate('window.fishingReply.state.id');assert.equal((await actor()).heroLoadout.itemId,'net');
 const identity=store.db.prepare('SELECT identity FROM guests LIMIT 1').get().identity;store.marine.grant(identity,'sea-bluefin-tuna');
 await menu('Choose pirate');await wait("document.querySelector('.dw-dialog')?.open");await browser.screenshot('01-return-to-harbor-explanation');await click('.dw-dialog [data-close]');assert.equal(await browser.evaluate('window.fishingReply.state.id'),first);
 await escape();await wait("document.querySelector('.naval-view-settings')?.open");await browser.screenshot('02-escape-voyage-actions');await textClick('Change hero & items · harbor','.naval-view-settings');await click('[data-action=harbor]');
 await wait("document.querySelector('.dw')?.dataset.phase==='harbor'&&document.querySelector('.naval-heroes[open]')");assert.notEqual(await browser.evaluate('window.fishingReply.state.id'),first);
 assert.equal(await browser.evaluate("document.querySelector('.naval-heroes [data-utility]').value"),'net');assert.equal(await browser.evaluate("[...document.querySelectorAll('[data-marine-card] option')].some(o=>o.value==='sea-bluefin-tuna')"),true);
 await change('[data-utility]','glasses');await change('[data-marine-card]','sea-bluefin-tuna');await click('[data-hero=buccaneer]');await wait("!document.querySelector('.naval-heroes[open]')");
 assert.equal((await actor()).heroId,'buccaneer');assert.equal((await actor()).heroLoadout.cardId,'sea-bluefin-tuna');assert.equal(await browser.evaluate("!document.querySelector('.dw-toast').hidden&&document.querySelector('.dw-toast').textContent.includes('Connection interrupted')"),false,'intentional return is not a connection failure');await browser.screenshot('03-harbor-preparation-controls');
 await click('.dw-harbor-actions [data-action=hero]');await wait("Boolean(document.querySelector('.naval-heroes[open]'))");await change('[data-utility]','net');await click('[data-hero=quartermaster]');await wait("!document.querySelector('.naval-heroes[open]')");assert.equal((await actor()).heroLoadout.itemId,'net');
 await click('[data-action=ready]');await click('[data-action=start]');await wait("document.querySelector('.dw')?.dataset.phase==='live'");assert.equal((await actor()).heroId,'quartermaster');report.checks.push('actual Pirates lobby entry, at-sea choices fixed, cancel return, Escape actions, fresh harbor, owned-card refresh, repeated hero/utility changes, Ready and Cast off');
 await escape();await wait("document.querySelector('.naval-view-settings')?.open");await textClick('Abandon voyage · return to Pirates','.naval-view-settings');await browser.screenshot('04-abandon-warning');await click('.dw-dialog [data-close]');assert.equal(await browser.evaluate("document.querySelector('.dw').dataset.phase"),'live');
 await menu('Abandon voyage · return to Pirates');await click('[data-action=confirm-exit]');await wait("!document.querySelector('.dw')&&!document.querySelector('.pirates-voyage')");await browser.screenshot('05-back-in-pirates');
 await wait("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Co-op expedition'&&!b.disabled)");await textClick('Co-op expedition');await wait("Boolean(document.querySelector('.naval-heroes[open]'))");assert.equal(await browser.evaluate("[...document.querySelectorAll('[data-marine-card] option')].some(o=>o.value==='sea-bluefin-tuna')"),true);
 await change('[data-utility]','glasses');await click('[data-hero=buccaneer]');await wait("document.querySelector('.dw')?.dataset.phase==='live'");assert.notEqual(await browser.evaluate('window.fishingReply.state.id'),first);assert.equal((await actor()).heroId,'buccaneer');assert.equal((await actor()).heroLoadout.itemId,'glasses');
 await menu('Abandon voyage · return to Pirates');await click('[data-action=confirm-exit]');await wait("!document.querySelector('.pirates-voyage')");assert.equal(store.load(identity).coins,0);report.checks.push('cancel abandonment keeps voyage; confirmed leave waits for server then releases lobby reservation; same guest re-enters fresh with new hero/item and owned cards; no unfinished payout');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;report.ui=await browser.evaluate('document.body.textContent.slice(-2500)').catch(()=>null);await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();store.close();}
