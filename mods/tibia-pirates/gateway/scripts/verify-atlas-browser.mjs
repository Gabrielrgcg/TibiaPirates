import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createLootPreview} from '../../fishing/scripts/preview-loot.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/atlas-ui/workflow');await mkdir(output,{recursive:true});
const app=await createLootPreview({directory:await mkdtemp(resolve(output,'save-'))});
let browser;const report={checks:[],buttons:[],screenshots:[]};
try{
 const address=await app.listen(0);browser=await reviewBrowser(output);const base='http://127.0.0.1:'+address.port;
 const wait=expression=>browser.wait(()=>browser.evaluate(expression));
 async function click(selector){
  await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&!e.disabled&&!e.closest('[hidden]')&&(!e.closest('[inert]')||!!e.closest('dialog[open]'))&&e.checkVisibility();})()`);
  const point=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))};})()`);
  assert.ok(point.hit,'Control is covered: '+selector);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1});
 }
 async function choose(selector,value){await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
 async function key(key,code=key){for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:({Escape:27,Tab:9,Enter:13,' ':32}[key]??key.toUpperCase().charCodeAt(0))});}
 async function audit(screen){
  const controls=await browser.evaluate(`[...document.querySelectorAll('button,summary,input,select')].filter(e=>e.checkVisibility()).map(e=>({tag:e.tagName,label:e.getAttribute('aria-label')||e.textContent.trim()||e.closest('label')?.textContent.trim()||e.getAttribute('placeholder'),disabled:e.disabled===true,nested:Boolean(e.querySelector('button,a,input,select')),background:getComputedStyle(e).backgroundImage}))`);
  for(const c of controls){assert.ok(c.label,screen+' control needs a name');if(c.tag==='BUTTON')assert.equal(c.nested,false,screen+': nested interactive control');}
  report.buttons.push({screen,controls});
 }
 async function shot(name){console.log('Screenshot: '+name);await browser.screenshot(name);report.screenshots.push(name+'.png');}
 await browser.navigate(base);await wait("window.game?.state?.phase==='harbor'&&!document.querySelector('.dw').hidden");
 await browser.evaluate("document.querySelector('#review').hidden=true");
 for(const [width,height]of [[1920,1080],[1366,768],[390,844]]){
  await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
  await shot('harbor-'+width);assert.equal(await browser.evaluate("document.querySelector('.dw-harbor').scrollWidth<=document.querySelector('.dw-harbor').clientWidth+1"),true,'harbor must fit width '+width);
 }
 await audit('harbor');await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=quartermaster]');await choose('.naval-heroes[open] [data-utility]','net');
 assert.equal(await browser.evaluate("document.querySelectorAll('.naval-heroes[open] [aria-pressed=true]').length"),1);
 assert.equal(await browser.evaluate("game.state.phase"),'harbor','selecting a hero must not depart');
 await audit('hero selection');await shot('hero-selection-mobile');await click('[data-confirm-hero]');await wait("!document.querySelector('.naval-heroes[open]')");
 await click('[data-tab=shop]');await audit('ship equipment');assert.equal(await browser.evaluate("[...document.querySelectorAll('[data-buy]')].every(b=>b.disabled)"),true,'empty wallet explains unavailable purchases');
 await choose('[data-gear=classId]','wooden-boat');await click('[data-action=equip]');await wait("game.state.loadout.classId==='wooden-boat'");
 await click('[data-tab=crew]');await audit('crew');await click('[data-tab=journal]');await wait("Boolean(document.querySelector('.dw-book-grid'))");
 assert.ok(await browser.evaluate("document.querySelector('.dw-book-grid').textContent.includes('first delivered catch')"));await click('[data-book=guide]');await wait("document.querySelectorAll('[data-species]').length===20");
 await choose('[data-sort]','desc');assert.equal(await browser.evaluate("document.querySelector('[data-species]').dataset.species"),'sea-leviathan');
 await audit('field guide');await shot('field-guide-mobile');await click('[data-tab=pirate]');await click('[data-action=start]');await wait("game.state.phase==='live'");
 await key('Escape');await wait("Boolean(document.querySelector('.pirates-voyage-menu[open]'))");
 assert.equal(await browser.evaluate("document.querySelector('[data-menu-time]').textContent"),'Voyage continues');await audit('voyage menu');await shot('voyage-menu-mobile');await key('Escape');
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
 // Prepare an isolated fish, then use the same physical net aim/collision as ordinary play.
 await browser.evaluate("document.querySelector('#review').hidden=false");await click('#setup');await browser.evaluate("document.querySelector('#review').hidden=true;game.renderer.canvas.focus()");await key('3','Digit3');await wait('game.renderer.selectedItemSlot()===3');
 const point=await browser.evaluate("(()=>{const p=game.renderer.project(275.5,248,0),b=game.renderer.canvas.getBoundingClientRect();return{x:p.x+b.x,y:p.y+b.y};})()");await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});await wait('Boolean(game.renderer.netPreview?.landing)');
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});await new Promise(resolve=>setTimeout(resolve,200));await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
 await wait('game.state.cargo.length===1');await shot('catch-secured');
 await click('.dw-haul-control');await audit('catch manifest');await click('[data-release]');await audit('release confirmation');await click('.dw-dialog [data-close]:last-child');
 assert.equal(await browser.evaluate('game.state.cargo.length'),1,'cancel release keeps catch');
 await browser.evaluate("document.querySelector('#review').hidden=false");await click('#finish');await browser.evaluate("document.querySelector('#review').hidden=true");await wait("document.querySelector('.dw-chest-reward h4')?.textContent==='Serenity'");
 assert.ok(await browser.evaluate("document.querySelector('.dw-chest-reward').textContent.includes('NEW CARD')"));await audit('reward receipt');
 const settled=await browser.evaluate('JSON.stringify(game.state.result.personal)');
 await browser.evaluate("game.transport.command('development',{action:'inspect'})");await wait("document.querySelector('[data-chest-progress]').textContent==='1 / 1 opened'");
 assert.equal(await browser.evaluate('JSON.stringify(game.state.result.personal)'),settled,'snapshot refresh preserves committed receipt');
 for(const [width,height]of [[1920,1080],[1366,768],[390,844]]){await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});await shot('chest-card-'+width);assert.equal(await browser.evaluate("document.querySelector('.dw-results-card').scrollWidth<=document.querySelector('.dw-results-card').clientWidth+1"),true);}
 await click('.dw-results [data-action=collection]');await wait("Boolean(document.querySelector('[data-collection-dialog] [data-species]'))");
 assert.equal(await browser.evaluate("document.querySelector('[data-collection-dialog] [data-species]').dataset.species"),'sea-ocean-sunfish');
 await audit('delivered collection');await shot('collection-mobile');
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('collection-desktop');
 await choose('[data-filter]','all');await choose('[data-sort]','desc');await wait("document.querySelectorAll('[data-species]').length===20");await click('[data-species=sea-leviathan]');
 await wait("document.querySelector('.dw-book-detail canvas').getContext('2d').getImageData(0,0,384,224).data.some((v,i)=>i%4===3&&v>0)");await shot('collection-all-species');
 await click('[data-book=cards]');await click('[data-species=sea-ocean-sunfish]');assert.ok(await browser.evaluate("document.querySelector('.dw-book-detail').textContent.includes('1 owned copy')"));
 await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await shot('collection-reduced-motion');
 await key('Escape');await click('.dw-results [data-action=restart]');await wait("game.state.phase==='harbor'");await click('[data-tab=journal]');await click('[data-book=cards]');await click('[data-species=sea-ocean-sunfish]');await click('[data-equip-card=sea-ocean-sunfish]');await wait("game.state.crew.find(a=>!a.bot).heroLoadout.cardId==='sea-ocean-sunfish'");await click('[data-tab=pirate]');await click('[data-harbor-content] [data-action=hero]');await choose('.naval-heroes[open] [data-marine-card]','');await click('[data-confirm-hero]');await wait("game.state.crew.find(a=>!a.bot).heroLoadout.cardId===null");await wait("document.activeElement?.matches('[data-harbor-content] [data-action=hero]')");await key('Tab');await wait("document.activeElement?.matches('[data-harbor-content] [data-action=collection]')");assert.ok(await browser.evaluate("document.activeElement.matches(':focus-visible')"));await shot('harbor-keyboard-focus');
 report.performance=await browser.evaluate('game.presentationStats');report.checks.push('harbor-first preparation','explicit hero save','equipment purchase availability','saved boat loadout','crew preparation','empty collection','size-sorted field guide','shared Escape menu','real net capture','release cancellation','automatic committed chest reveal','snapshot does not replay rewards','earned catch collection','all-species silhouettes','marine card copies','equip and unequip marine card','keyboard focus','desktop/mobile containment','reduced motion preference');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify({passed:true,checks:report.checks.length,performance:report.performance,output}));
}catch(error){report.failure=error.stack;if(browser){await browser.screenshot('failure').catch(()=>{});report.ui=await browser.evaluate('document.body.innerText.slice(-2000)').catch(()=>null);}throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
