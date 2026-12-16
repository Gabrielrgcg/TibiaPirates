import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {BountyStore} from '../../naval/src/bounty-store.mjs';
import {CareerStore} from '../../fishing/src/career-store.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/pirates-home-review');await mkdir(output,{recursive:true});
const directory=await mkdtemp(resolve(output,'saves-')),identity='guest:home-review',guestToken='a'.repeat(64),fishToken='aa11bb22-1111-2222-3333-444455556666';
const campaign=new BountyStore(resolve(directory,'campaign.sqlite')),fishing=new CareerStore(resolve(directory,'fishing.sqlite'));
campaign.addGuest(guestToken,identity);const save=campaign.createCampaign(identity,1);campaign.saveCampaign(identity,{...save,achievements:[{id:'nix',title:'Lights Out',difficulty:'standard',ceiling:100}]});
fishing.db.prepare('INSERT INTO guests VALUES(?,?)').run(fishToken,identity);
fishing.settle({id:'home-review-delivery',participants:[identity],catches:[{creatureId:'first',speciesId:'sea-ocean-sunfish',value:78},{creatureId:'second',speciesId:'sea-bluefin-tuna',value:110},{creatureId:'third',speciesId:'sea-swordfish',value:135}]},()=>0);
campaign.close();fishing.close();
const app=await createPiratesDev({directory});let browser,failProfile=false;const report={checks:[],screenshots:[],errors:[],commands:[]};const command=app.authority.command;app.authority.command=(...args)=>{const result=command(...args);if(args[1]!=='pirates.get')report.commands.push({type:args[1],crew:result.d.crew?.status});return result;};
const handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{if(req.url==='/local/profile'&&failProfile){failProfile=false;res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Career connection interrupted. Refresh to try again.'}));return;}handler(req,res);});
try{
 const address=await app.listen(0),base='http://127.0.0.1:'+address.port;browser=await reviewBrowser(output);
 const wait=e=>browser.wait(()=>browser.evaluate(e));
 async function click(selector){await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&e.checkVisibility({visibilityProperty:true})&&!e.disabled;})()`);const p=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))};})()`);assert.ok(p.hit,'Covered '+selector);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1});}
 async function button(text){
  const expression="[...document.querySelectorAll('button')].find(b=>b.checkVisibility({visibilityProperty:true})&&!b.disabled&&(!b.closest('[inert]')||b.closest('dialog[open]'))&&b.textContent.trim()==="+JSON.stringify(text)+")";
  await wait('Boolean('+expression+')');
  const p=await browser.evaluate('(()=>{const e='+expression+";e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))};})()");
  assert.ok(p.hit,'Covered control '+text);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1});
 }
 async function shot(name){await browser.screenshot(name);report.screenshots.push(name+'.png');}
 await browser.send('Network.setCookie',{name:'tw_bounty',value:guestToken,url:base,path:'/',httpOnly:true});await browser.send('Network.setCookie',{name:'deepwater_guest',value:fishToken,url:base,path:'/',httpOnly:true});
 await browser.navigate(base);await wait("document.querySelector('.captain-career')?.textContent.includes('323')");await browser.evaluate('document.fonts.ready');
 assert.equal(app.authority.busy(1),false);assert.equal(await browser.evaluate("document.querySelectorAll('.pirates-mode').length"),3);assert.ok(await browser.evaluate("document.querySelector('.captain-career').textContent.includes('3 / 20')"));
 await wait("[...document.querySelectorAll('.captain-catch-strip canvas')].every(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((n,i)=>i%4===3&&n))");
 for(const [width,height]of [[1920,1080],[1366,768],[390,844]]){await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});await browser.evaluate('window.scrollTo(0,0);document.querySelector(".tw-app").scrollTop=0');assert.ok(await browser.evaluate("document.querySelector('.pirates-home').scrollWidth<=document.querySelector('.pirates-home').clientWidth+2"),'Home fits '+width);await shot('home-'+width);}
 report.checks.push('real saved profile, medals and identity-scoped catches','no voyage reservation on home reads','three distinct game areas','desktop and mobile containment');
 await click('[aria-label="Harbor notifications"]');await wait("document.querySelector('.captain-notifications[open]')?.textContent.includes('All quiet')");await shot('notifications-empty');await click('[aria-label="Close notifications"]');
 await button('Achievements');await wait("document.querySelector('.captain-achievements.is-expanded')");assert.equal(await browser.evaluate("document.querySelectorAll('.captain-medals .is-earned').length"),1);await click('.captain-medals details:first-child summary');await shot('achievements-mobile');
 await button('Harbor');await click('[aria-label="Refresh captain progress"]');await wait("!document.querySelector('[aria-label=\"Refresh captain progress\"]').disabled");failProfile=true;await click('[aria-label="Refresh captain progress"]');await wait("document.querySelector('.captain-data-error')?.textContent.includes('interrupted')");assert.ok(await browser.evaluate("document.querySelector('.captain-career').textContent.includes('323')"));await click('[aria-label="Refresh captain progress"]');await wait("!document.querySelector('.captain-data-error')");
 report.checks.push('achievement details','notification empty state','profile error preserves facts and can retry');
 await button('Prepare crew');await button('Create crew');await wait("document.querySelector('.pirates-roster')");await button('Harbor');
 await button('Catch collection');await wait("document.querySelector('.captain-collection[open] .dw-specimen')");assert.equal(await browser.evaluate("document.querySelectorAll('.captain-collection .dw-specimen').length"),3);await shot('collection-with-active-crew');assert.ok(app.authority.busy(1));
 await browser.evaluate("(()=>{const select=document.querySelector('.captain-collection [data-filter]');select.value='all';select.dispatchEvent(new Event('change',{bubbles:true}));})()");await wait("document.querySelectorAll('.captain-collection .dw-specimen').length===20");
 await click('.captain-collection [data-search]');await browser.send('Input.insertText',{text:'tuna'});await wait("document.querySelectorAll('.captain-collection .dw-specimen').length===1");assert.equal(await browser.evaluate("document.querySelector('.captain-collection .dw-specimen').dataset.species"),'sea-bluefin-tuna');
 await browser.evaluate("(()=>{const input=document.querySelector('.captain-collection [data-search]');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));const select=document.querySelector('.captain-collection [data-sort]');select.value='desc';select.dispatchEvent(new Event('change',{bubbles:true}));})()");await wait("document.querySelector('.captain-collection .dw-specimen')?.dataset.species==='sea-leviathan'");assert.ok(await browser.evaluate("document.querySelector('.captain-collection').scrollWidth<=document.querySelector('.captain-collection').clientWidth+2"));await shot('collection-all-mobile');
 report.checks.push('collection all-species, search and size controls');await click('[aria-label="Close catch collection"]');
 await click('.pirates-home-tools button:first-child');await wait("document.querySelector('.captain-notifications[open]')?.textContent.includes('Your crew is preparing')");await shot('notifications-crew');await button('Open your crew ↗');await button('Leave crew');await wait("!document.querySelector('.pirates-invite')");await button('Harbor');
 report.checks.push('collection stays read-only during active competition crew','actionable crew notification');
 await button('Continue campaign');assert.ok(await browser.evaluate("document.querySelector('.pirates-entry-loading[role=status]')||document.querySelector('.cp-slot')"),'Mode entry has visible progress or its ready screen');await wait("document.querySelector('.cp-slot')||document.querySelector('[data-slot]')");await wait("!document.querySelector('.pirates-entry-loading')");report.checks.push('mode entry displays progress until its screen is ready');
 await button('Return to Pirates');await wait("!document.querySelector('.pirates-voyage')");
 await button('Prepare expedition');await wait("document.querySelector('.pirates-voyage .dw[data-phase=harbor]:not([hidden])')?.style.visibility===''");assert.equal(await browser.evaluate("document.querySelector('.pirates-voyage .dw').dataset.phase"),'harbor');await click('.dw-harbor [data-action=exit]');await wait("!document.querySelector('.pirates-voyage')");
 report.checks.push('campaign saves reachable and return works','fishing preparation remains harbor-first');
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});await click('[aria-label="Sound settings"]');await wait("document.querySelector('dialog[open]')");await shot('sound-settings');await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await button('Harbor');for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 assert.ok(await browser.evaluate("document.activeElement.textContent==='Your crew'&&document.activeElement.matches(':focus-visible')"));await shot('home-keyboard-focus');
 await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await shot('home-reduced-motion');
 report.checks.push('native keyboard focus','reduced-motion home');
 await browser.send('Network.clearBrowserCookies');await browser.evaluate('sessionStorage.clear()');await browser.navigate(base);await wait("document.querySelector('.captain-career dd')?.textContent==='0'");
 assert.equal(await browser.evaluate("document.querySelector('.pirates-mode .btn--primary').textContent"),'New campaign');assert.ok(await browser.evaluate("document.querySelector('.captain-career').textContent.includes('0 / 20')"));report.checks.push('fresh captain sees own empty career and New campaign first');
 report.controls=await browser.evaluate("[...document.querySelectorAll('.pirates-home button')].filter(b=>b.checkVisibility()).map(b=>({label:b.getAttribute('aria-label')||b.textContent.trim(),disabled:b.disabled,nested:!!b.querySelector('button,a,input,select')}))");assert.ok(report.controls.every(b=>b.label&&!b.nested));
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify({passed:true,checks:report.checks.length,output}));
}catch(error){report.failure=error.stack;if(browser){await browser.screenshot('failure').catch(()=>{});report.ui=await browser.evaluate('document.body.innerText.slice(-2500)').catch(()=>null);}throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
