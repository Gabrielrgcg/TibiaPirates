import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {checkBoat} from '../src/campaign-shipyard.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/test-results/diagonal-bow');await mkdir(folder,{recursive:true});
const directory=await mkdtemp(resolve(folder,'isolated-')),app=await createPiratesDev({directory}),address=await app.listen(0);
const ledger=new BountyStore(resolve(directory,'campaign.sqlite')),browser=await reviewBrowser(folder);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async expression=>{for(let n=0;n<200;n++){if(await browser.evaluate(expression))return;await pause(250);}throw Error('UI timeout: '+expression);};
const click=async selector=>{await wait(`document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
const textClick=async text=>{const expression=`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;await wait(`Boolean(${expression})`);await browser.evaluate(`${expression}.click()`);};
const report={checks:[],errors:[]};
try{
 await browser.navigate(`http://127.0.0.1:${address.port}`);await textClick('Open the sea chart');await click('#board');await click('[data-slot="1"]');await wait("Boolean(document.querySelector('.cp-harbor'))");
 const row=ledger.db.prepare('SELECT identity,id FROM bounty_campaigns WHERE slot=1').get();
 for(const [length,width]of [[10,5],[15,9]]){
  const save=ledger.loadCampaign(row.identity,row.id),boat={...save.boat,length,width};assert.equal(checkBoat(boat).ready,true);
  ledger.saveCampaign(row.identity,{...save,boat});
  await textClick('← Saved campaigns');await click('[data-slot="1"]');await textClick('Shipyard →');await wait(`document.querySelector('.cp-yard-size')?.textContent.startsWith('${length} × ${width}')`);
  await pause(1800);await browser.screenshot(`shipyard-${length}x${width}`);await textClick('Return to port →');
  report.checks.push(`${length}x${width} canonical diagonal bow, fitting support and native shipyard preview`);
 }
 await textClick('Open the sea chart →');await click('[data-difficulty="story"]');await click('.atlas-launch');await wait("!document.querySelector('.cp-screen,.arcade-chart')");
 await pause(2000);await browser.screenshot('voyage-p45');
 for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'c',code:'KeyC',windowsVirtualKeyCode:67});
 await pause(2000);await browser.screenshot('voyage-third-person');report.checks.push('normal departure with the same bow in both cameras');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);assert.deepEqual(report.errors,[]);
 console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();ledger.close();}
