import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {reviewBrowser} from './review-browser.mjs';
const folder=resolve(process.argv[2]??'build/test-results/draft-layout');await mkdir(folder,{recursive:true});
const directory=await mkdtemp(resolve(folder,'isolated-')),app=await createPiratesDev({directory}),address=await app.listen(0),browser=await reviewBrowser(folder);
try{
 await browser.navigate(`http://127.0.0.1:${address.port}`);
 await browser.wait(()=>browser.evaluate("Boolean(sessionStorage.getItem('pirates.local.captain'))"));
 const local=await browser.evaluate("JSON.parse(sessionStorage.getItem('pirates.local.captain'))"),rival=app.authority.createGuest();
 const cmd=(p,t,d={})=>app.authority.command(p.token,'pirates.'+t,d);
 for(const p of [local,rival]){cmd(p,'create',{mode:'ship-wars',crewSize:1});cmd(p,'ready',{ready:true});cmd(p,'queue');}
 cmd(local,'accept',{accept:true});cmd(rival,'accept',{accept:true});
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.pirates-item-chest'))"));
 await browser.wait(()=>browser.evaluate("[...document.querySelectorAll('canvas[data-hero]')].every(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0))"));
 await browser.screenshot('desktop');
 const bounds=await browser.evaluate("(()=>{const s=document.querySelector('.pirates-item-chest').getBoundingClientRect(),g=document.querySelector('.pirates-draft-grid').getBoundingClientRect();return {shopRight:s.right,heroesLeft:g.left,scroll:document.documentElement.scrollWidth,width:innerWidth};})()");
 assert.ok(bounds.shopRight<bounds.heroesLeft);assert.ok(bounds.scroll<=bounds.width);
 await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
 await browser.evaluate("document.querySelector('.pirates-draft-grid').scrollIntoView({block:'start'})");await browser.screenshot('mobile-heroes');
 await browser.evaluate("document.querySelector('.pirates-item-chest').scrollIntoView({block:'start'})");await browser.screenshot('mobile-shop');
 assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);
 await writeFile(resolve(folder,'report.json'),JSON.stringify({bounds,errors},null,2));console.log('Desktop side-by-side draft and mobile hero/shop layout passed.');
}finally{await browser.close();await app.close();}
