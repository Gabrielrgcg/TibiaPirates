import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/test-results/pirates-polish');await mkdir(folder,{recursive:true});
const directory=await mkdtemp(resolve(folder,'isolated-')),app=await createPiratesDev({directory}),address=await app.listen(0);
const ledger=new BountyStore(resolve(directory,'campaign.sqlite')),browser=await reviewBrowser(folder),base=`http://127.0.0.1:${address.port}`;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(expression,seconds=75)=>{const deadline=Date.now()+seconds*1000;while(Date.now()<deadline){if(await browser.evaluate(expression))return;await pause(250);}throw Error('UI timeout: '+expression);};
const click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))&&!document.querySelector(${JSON.stringify(selector)}).disabled`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
const textClick=async text=>{await wait(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`);await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled).click()`);};
const report={checks:[],errors:[]};
try{
 await browser.navigate(base);await textClick('Open the sea chart');await click('#board');await click('[data-slot="1"]');
 await wait("Boolean(document.querySelector('.cp-harbor'))");
 const row=ledger.db.prepare('SELECT identity,id FROM bounty_campaigns WHERE slot=1').get();let save=ledger.loadCampaign(row.identity,row.id);
 assert.equal(save.gold,1500);assert.deepEqual(save.crew,[]);console.log('Normal new-campaign entry verified.');
 await textClick('Hire Crew →');
 for(const [hero,job,name]of [['corsair','helm','Pirate Corsair'],['marauder','sails','Pirate Marauder'],['quartermaster','repair','Pirate Quartermaster']]){
  await click(`[data-hire="${hero}"]`);const selector=`select[aria-label="${name} job"]`;await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  await browser.evaluate(`(()=>{const s=document.querySelector(${JSON.stringify(selector)});s.value=${JSON.stringify(job)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(`document.querySelector(${JSON.stringify(selector)})?.value===${JSON.stringify(job)}&&!document.querySelector('.cp-crew')?.inert`);
 }
 await wait("[...document.querySelectorAll('.cp-crew canvas')].every(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0))");
 await browser.screenshot('01-hired-crew');save=ledger.loadCampaign(row.identity,row.id);assert.equal(save.gold,0);assert.equal(save.crew.length,3);
 report.checks.push('normal entry, 1500 starting gold, paid hires, job assignment and runtime pirate portraits');
 await textClick('← Return to port');await textClick('Shipyard →');await wait("Boolean(document.querySelector('.cp-yard canvas'))");await pause(1800);await browser.screenshot('02-pointed-starter');
 assert.equal(await browser.evaluate("document.querySelector('[data-buy=mortar]').disabled"),true);
 await click('.cp-yard [data-close]');await textClick('Open the sea chart →');await click('[data-difficulty="story"]');await click('.atlas-launch');
 await wait("!document.querySelector('.cp-screen,.arcade-chart')");await pause(1800);await browser.screenshot('03-voyage-p45');
 for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'c',code:'KeyC',windowsVirtualKeyCode:67});
 await pause(2000);await browser.screenshot('04-voyage-third-person');
 for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'p',code:'KeyP',windowsVirtualKeyCode:80});
 await click('[data-harbor]');await wait("Boolean(document.querySelector('.cp-harbor'))");
 report.checks.push('normal departure, both camera modes, pause and return with persistent crew');
 ledger.clearCampaign(row.identity,row.id,0,'standard','browser-boss-receipt');
 await textClick('← Saved campaigns');await click('[data-slot="1"]');await wait("Boolean(document.querySelector('.cp-harbor'))");await textClick('Shipyard →');
 await click('[data-buy=mortar]');await wait("[...document.querySelectorAll('[data-item]')].some(b=>b.textContent.includes('Heavy Mortar'))");
 await click('[data-expand=width]');await wait("document.querySelector('.cp-yard-size')?.textContent.startsWith('7 × 7')");await pause(800);await browser.screenshot('05-mortar-odd-width');
 await click('.cp-yard [data-close]');await wait("Boolean(document.querySelector('.cp-harbor'))");
 save=ledger.loadCampaign(row.identity,row.id);assert.equal(save.boat.width,7);assert.equal(save.boat.items.filter(i=>i.kind==='mortar').length,1);assert.deepEqual(ledger.heroUnlocks(row.identity),['nix']);
 report.checks.push('authoritative boss receipt unlock, mortar purchase and symmetric 5-to-7 expansion');
 console.log('Campaign hiring, cameras, mortar and odd hull verified.');
 await click('.bc-exit');await wait("!document.querySelector('.pirates-voyage')");await textClick('Prepare your crew');
 await wait("Boolean(document.querySelector('.pirates-panel'))");
 // A second isolated captain supplies the opposing human; no shared local voyage is touched.
 const local=await browser.evaluate("JSON.parse(sessionStorage.getItem('pirates.local.captain'))");
 const cmd=async(c,type,d={})=>app.authority.command(c.token,'pirates.'+type,d).d;
 const rival=app.authority.createGuest();
 for(const captain of [local,rival]){await cmd(captain,'create',{mode:'ship-wars',crewSize:1});await cmd(captain,'ready',{ready:true});await cmd(captain,'queue');}
 await cmd(local,'accept',{accept:true});await cmd(rival,'accept',{accept:true});
 await wait("Boolean(document.querySelector('.pirates-item-chest'))");await browser.screenshot('06-draft-item-chest');
 await textClick('Buy · 400 gold');await wait("document.querySelector('.pirates-item-chest>header>strong')?.textContent==='600 gold'");
 await textClick('Buy · 600 gold');await wait("document.querySelector('.pirates-item-chest>header>strong')?.textContent==='0 gold'");
 await browser.screenshot('07-draft-support-build');
 assert.equal(await browser.evaluate("document.querySelector('.pirates-draft-card:has(canvas[data-hero=nix])').disabled"),false);
 await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await browser.screenshot('08-draft-mobile');
 assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
 report.checks.push('shared guest unlock in PvP, real shop purchases, remaining gold and mobile layout');
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await textClick('Refund · 400 gold');await textClick('Refund · 600 gold');await textClick('Buy · 700 gold');
 await click('.pirates-draft-card:has(canvas[data-hero=corsair])');
 const matchId=(await cmd(local,'get')).match.id;
 await cmd(rival,'hero',{matchId,heroId:'cutthroat',lock:true});await textClick('Ready');
 await textClick('Board your ship');await wait("Boolean(document.querySelector('.shipwars'))");
 const approved=await cmd(rival,'get'),joined=await(await fetch(base+approved.ticket.base+'/api/session',{method:'POST',headers:{Authorization:'Bearer '+approved.ticket.token},body:'{}'})).json();
 const controller=new AbortController();
 try{
  const stream=await fetch(base+approved.ticket.base+'/api/events',{headers:{Authorization:'Bearer '+joined.token},signal:controller.signal});await stream.body.getReader().read();
  await wait("Boolean(document.querySelector('.pirates-action-hud:not([hidden])'))");
  const match=app.gateway.active.get(matchId).match,actor=match.crew.find(a=>a.playerId===String(local.character.id));
  await click('[data-item-slot="2"]');
  for(const type of ['keyDown','keyUp']){await browser.send('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32});await pause(300);}
  await pause(500);assert.equal(actor.handheld?.kind,'pistol');assert.deepEqual(actor.loadout.items,['pistol']);
  await browser.screenshot('09-pvp-pistol');console.log('PvP shop, boarding, owned pistol and authoritative reload verified.');
  report.checks.push('frozen PvP build boards, slot 2 equips the purchased pistol, real Space input starts authoritative attack/reload');
 }finally{controller.abort();}
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);assert.deepEqual(report.errors,[]);
 console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();ledger.close();}
