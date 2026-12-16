import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/test-results/arcade-seas');await mkdir(folder,{recursive:true});
const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store}),address=await app.listen(0,'127.0.0.1');let browser;
const normal=app.server.listeners('request')[0];app.server.removeAllListeners('request');
app.server.on('request',(req,res)=>{
  if(req.url==='/__sea-profiles'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><link rel="icon" href="data:,"><style>body{margin:20px;background:#0b202b;color:#e8dfc8;font:14px system-ui}h1{font:28px Georgia}p{color:#aac9cb}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}article{border:1px solid #41616b;padding:10px}h2{font:20px Georgia;margin:0 0 8px}canvas{display:block;width:100%}small{display:block;margin-top:8px}</style><h1>Six seas of The Last Watch</h1><p>Seed 860 · Standard · gold shows the protected route · mint dashes mark optional small-ship shortcuts</p><div class="grid"></div>');}
  else normal(req,res);
});
const report={checks:[],errors:[]};
try{
  browser=await reviewBrowser(folder);await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async predicate=>{for(let i=0;i<160;i++){if(await predicate())return;await pause(150);}throw Error('Arcade sea browser readiness timed out.');};
  const click=async selector=>{await wait(()=>browser.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`));await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
  await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait(()=>browser.evaluate("Boolean(document.querySelector('#board'))"));
  await browser.evaluate("(async()=>{const {ShipWarsRenderer}=await import('/src/renderer.mjs'),original=ShipWarsRenderer.prototype.frame;ShipWarsRenderer.prototype.frame=function(...args){const result=original.apply(this,args);window.seaReview=this;return result;};})()");
  await click('#board');await click('[data-slot="1"]');await wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));
  await browser.evaluate("[...document.querySelectorAll('.cp-main-actions button')].find(b=>/sea chart/i.test(b.textContent)).click()");
  console.log('Normal port and campaign chart opened.');
  await wait(()=>browser.evaluate("document.querySelector('.atlas-sea')?.textContent.includes('Sheltered shoals')"));
  assert.match(await browser.evaluate("document.querySelector('.atlas-sea').textContent"),/Calm → Rippled/);await browser.screenshot('01-opening-chart');
  await click('[data-act="3"]');await wait(()=>browser.evaluate("document.querySelector('.atlas-sea').textContent.includes('Icebound approach')"));
  assert.ok(await browser.evaluate("document.querySelector('.atlas-launch').disabled"),'the new profiles never unlock later bosses');await browser.screenshot('02-icebound-chart-locked');
  await click('[data-act="0"]');await click('.atlas-launch');await wait(()=>app.match.campaignPhase==='approach');
  await wait(()=>browser.evaluate("window.seaReview?.viewState?.map?.generationVersion===4"));
  const opening=await browser.evaluate("({pieces:seaReview.viewState.map.islands.length,sea:seaReview.viewState.map.sea.name,rain:+(document.querySelector('.arcade-rain')?.style.opacity??0),climate:seaReview.viewState.campaign.weather.weatherLabel})");
  assert.equal(opening.sea,'Sheltered shoals');assert.ok(opening.pieces<=10);assert.equal(opening.rain,0);await pause(800);await browser.screenshot('03-normal-arcade-p45');
  await browser.evaluate("document.querySelector('.sw-ocean').focus()");for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'c',code:'KeyC',windowsVirtualKeyCode:67});
  await wait(()=>browser.evaluate("seaReview.cameraController.mode==='third'"));await pause(800);await browser.screenshot('04-normal-arcade-third');report.checks.push({normalArcade:opening});

  await browser.navigate(`http://127.0.0.1:${address.port}/__sea-profiles`);
  const profiles=await browser.evaluate(`(async()=>{
    const {generateBountyMap,terrainBody}=await import('/src/bounty-map.mjs'),{transformPolygon}=await import('/src/convex-geometry.mjs'),{terrainColor}=await import('/src/floating-terrain.mjs'),{BOUNTY_ACTS}=await import('/src/bounty-rules.mjs'),results=[];
    for(let index=0;index<6;index++){
      const map=generateBountyMap({index}),article=document.createElement('article'),heading=document.createElement('h2'),canvas=document.createElement('canvas'),caption=document.createElement('small');canvas.width=768;canvas.height=192;
      heading.textContent=(index+1)+' · '+BOUNTY_ACTS[index].title+' — '+map.sea.name;caption.textContent=map.islands.length+' pieces · '+map.clusters.length+' formations · '+map.islands.filter(o=>o.kind==='iceberg').length+' moving floes · Calm → '+map.sea.weatherLabel;article.append(heading,canvas,caption);document.querySelector('.grid').append(article);
      const c=canvas.getContext('2d');c.fillStyle=map.sea.palette.base;c.fillRect(0,0,768,192);c.strokeStyle='#d9be6b55';c.lineWidth=map.routeHalfWidth*2;c.lineCap='round';c.lineJoin='round';c.beginPath();map.sailingRoute.forEach((p,i)=>i?c.lineTo(p.x,192-p.y):c.moveTo(p.x,192-p.y));c.stroke();
      c.lineWidth=1.5;c.strokeStyle='#a9efcf';c.setLineDash([5,4]);for(const s of map.shortcuts){c.beginPath();c.moveTo(s.from.x,192-s.from.y);c.lineTo(s.to.x,192-s.to.y);c.stroke();}c.setLineDash([]);
      for(const island of map.islands){const body=terrainBody(island),poly=transformPolygon(body.geometry.polygons[0],body);c.fillStyle=terrainColor(island.kind);c.beginPath();poly.forEach((p,i)=>i?c.lineTo(p.x,192-p.y):c.moveTo(p.x,192-p.y));c.closePath();c.fill();c.strokeStyle=island.kind==='iceberg'?'#ffffff':'#193b42';c.stroke();}
      c.fillStyle='#fae399';c.font='13px system-ui';for(const l of map.landmarks)c.fillText('◆',l.x-4,192-l.y+4);
      for(const [x,y,color]of [[56,96,'#f7d981'],[650,108,'#e5a09b']]){c.strokeStyle=color;c.beginPath();c.arc(x,192-y,x===56?8:12,0,Math.PI*2);c.stroke();}
      results.push({index,theme:map.sea.name,pieces:map.islands.length,floes:map.islands.filter(o=>o.kind==='iceberg').length,shortcuts:map.shortcuts.length});
    }return results;
  })()`);
  assert.equal(profiles.length,6);assert.ok(profiles.every(p=>p.pieces<=50&&p.floes<=8));await browser.screenshot('05-six-sea-profiles');report.checks.push({profiles});

  await browser.navigate(`http://127.0.0.1:${address.port}/web/shoals.html?act=3&motion=paused`);await wait(()=>browser.evaluate("document.querySelector('#metrics')?.textContent.includes('Icebound approach')"));
  const workshop=await browser.evaluate(`(async()=>{
    const select=document.querySelector('#island');select.value=[...select.options].find(o=>o.textContent.startsWith('ice-path-1')).value;select.dispatchEvent(new Event('change'));const bankId=select.value,bankPushDisabled=document.querySelector('#push-iceberg').disabled;
    const size=document.querySelector('#ice-size');size.value=12;size.dispatchEvent(new Event('input'));document.querySelector('#metrics').scrollIntoView({block:'center'});
    const original=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;let saved;URL.createObjectURL=blob=>{saved=blob.text();return original.call(URL,blob);};HTMLAnchorElement.prototype.click=()=>{};
    try{document.querySelector('#export').click();const map=JSON.parse(await saved),bank=map.islands.find(o=>o.id===bankId);return {bankPushDisabled,kind:bank.kind,cluster:bank.clusterId,size:bank.sizeM,version:map.generationVersion,theme:map.sea.name};}
    finally{URL.createObjectURL=original;HTMLAnchorElement.prototype.click=click;}
  })()`);
  assert.ok(workshop.bankPushDisabled);assert.equal(workshop.kind,'icebank');assert.ok(workshop.cluster);assert.equal(workshop.size,12);assert.equal(workshop.version,4);await pause(700);await browser.screenshot('06-workshop-fixed-ice-p45');
  await click('[data-camera="third"]');await pause(800);await browser.screenshot('07-workshop-ice-third');assert.equal(await browser.evaluate("document.querySelector('#error').textContent"),'');report.checks.push({workshop});
  for(const [act,name]of [[1,'coral-gardens'],[2,'rock-channels']]){
    await browser.navigate(`http://127.0.0.1:${address.port}/web/shoals.html?act=${act}&motion=paused`);await wait(()=>browser.evaluate("Boolean(document.querySelector('#metrics')?.textContent.includes('formations'))"));
    await click('[data-camera="third"]');await pause(1000);await browser.screenshot('08-'+name);assert.equal(await browser.evaluate("document.querySelector('#error').textContent"),'');
  }
  report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(report.errors,[]);report.passed=true;
  console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2)+'\n');await browser?.close();await app.close();store.close();}
