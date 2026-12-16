import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {CareerStore} from '../../fishing/src/career-store.mjs';
import {createLootPreview} from '../../fishing/scripts/preview-loot.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/atlas-ui/rewards');await mkdir(output,{recursive:true});
const ledger=new CareerStore(),app=await createLootPreview({directory:await mkdtemp(resolve(output,'save-'))});let browser;
const report={checks:[]};
try{
 const catches=[{creatureId:'sunfish',speciesId:'sea-ocean-sunfish',value:100},{creatureId:'tuna',speciesId:'sea-bluefin-tuna',value:150},{creatureId:'whale',speciesId:'sea-moby-dick',value:500}];
 for(const [id,fish,roll]of [['gold',[catches[0]],1],['first',[catches[0]],0],['duplicate',[catches[0]],0],['multiple',catches,0]])ledger.settle({id,participants:['fixture'],catches:fish},()=>roll);
 const receipts=Object.fromEntries(['gold','first','duplicate','multiple'].map(id=>[id,ledger.receipt(id,'fixture')]));
 const address=await app.listen(0);browser=await reviewBrowser(output);await browser.navigate('http://127.0.0.1:'+address.port);const wait=expression=>browser.wait(()=>browser.evaluate(expression));
 await wait("window.game?.state?.phase==='harbor'");
 await browser.evaluate(`(async()=>{document.querySelector('#review').hidden=true;document.querySelector('#game').hidden=true;const {mountChestReveal}=await import('/modules/fishing/src/chest-reveal.mjs');const root=document.createElement('section');root.className='dw';root.id='reward-fixture';root.style.cssText='position:fixed;inset:0;z-index:500;display:grid;place-items:center';const host=document.createElement('section');host.className='dw-results-card';root.append(host);document.body.append(root);const plays=[];window.rewards={host,plays,receipts:${JSON.stringify(receipts)},view:mountChestReveal({element:host,play:cue=>plays.push(cue)})};})()`);
 const click=selector=>browser.evaluate(`document.querySelector('#reward-fixture ${selector}').click()`);
 await browser.evaluate("rewards.view.update('pending',null)");assert.equal(await browser.evaluate("rewards.host.querySelector('.dw-chest-reward').textContent"),'');
 await browser.evaluate("rewards.view.update('gold',rewards.receipts.gold)");await click('[data-skip]');await wait("rewards.host.querySelector('[data-chest-progress]').textContent==='1 / 1 opened'");
 await new Promise(resolve=>setTimeout(resolve,1000));assert.equal(await browser.evaluate('rewards.plays.length'),1,'skip must cancel the still-loading animation');
 assert.ok(await browser.evaluate("rewards.host.querySelector('.dw-chest-reward').textContent.includes('+100 coins')"));assert.equal(await browser.evaluate("Boolean(rewards.host.querySelector('.dw-chest-reward h4'))"),false);
 await browser.screenshot('gold-only');await browser.evaluate("rewards.view.update('gold',rewards.receipts.gold)");assert.equal(await browser.evaluate('rewards.plays.length'),1,'repeated snapshots must not replay');
 await browser.evaluate("rewards.view.update('first',rewards.receipts.first)");await wait("rewards.host.querySelector('.dw-chest-reward b')?.textContent==='NEW CARD'");await browser.screenshot('new-card');
 await browser.evaluate("rewards.view.update('duplicate',rewards.receipts.duplicate)");await click('[data-skip]');assert.equal(await browser.evaluate("rewards.host.querySelector('.dw-chest-reward b').textContent"),'+1 · 2 copies owned');await browser.screenshot('duplicate-card');
 await browser.evaluate("rewards.view.update('multiple',rewards.receipts.multiple)");await click('[data-skip]');await click('[data-open-next]');await click('[data-skip]');assert.equal(await browser.evaluate("rewards.host.querySelector('[data-chest-progress]').textContent"),'2 / 3 opened');await click('[data-reveal-all]');assert.equal(await browser.evaluate("rewards.host.querySelector('[data-chest-progress]').textContent"),'3 / 3 opened');await browser.screenshot('multiple-reveal-all');
 await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await browser.evaluate("rewards.view.update('calm',rewards.receipts.first)");await wait("rewards.host.querySelector('[data-chest-progress]').textContent==='1 / 1 opened'");assert.equal(await browser.evaluate("rewards.host.querySelectorAll('.pirates-reward-spark').length"),0);await browser.screenshot('reduced-motion-card');
 assert.equal(ledger.load('fixture').coins,1050,'presentation actions never pay again');
 report.checks=['delayed receipt','gold only','skip before artwork ready','new card','duplicate copies','multiple catches','open next','reveal all','repeated snapshot','reduced motion','presentation cannot change the ledger'];
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify({passed:true,checks:report.checks.length,output}));
}catch(error){report.failure=error.stack;await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();ledger.close();}
