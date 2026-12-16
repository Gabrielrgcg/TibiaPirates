import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'node:http';
import {createPiratesDev} from '../../dev.mjs';
import {reviewBrowser} from './review-browser.mjs';

const wardrobeOnly=process.argv.includes('--wardrobe-only');
const output=resolve('build/player-model-review');await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory:resolve(output,'saves')}),report={};let browser,timer;
const host=createServer((req,res)=>{
 if(req.url==='/__standard-player'){
  res.writeHead(200,{'Content-Type':'text/html'});res.end(`<!doctype html><html><style>body{margin:0;background:#102431;color:#e8dfca}canvas[data-review]{border:1px solid #89764f;background:#203239}</style><div id="game"></div><script type="module">
   import {mountShipWars,HttpShipWarsTransport} from '/pirates/modules/naval/src/avatar-client.mjs';
   import {DEFAULT_PLAYER_COLORS} from '/pirates/modules/naval/src/player-colors.mjs';
   window.game=await mountShipWars({element:document.querySelector('#game'),maxFps:2,transport:new HttpShipWarsTransport('/naval'),character:{name:'Warrior',outfit:{looktype:128,...DEFAULT_PLAYER_COLORS,addons:0}}});
  </script></html>`);return;
 }app.server.emit('request',req,res);
});
try{
 await app.listen(0);await new Promise(ok=>host.listen(0,'127.0.0.1',ok));const base='http://127.0.0.1:'+host.address().port;
 browser=await reviewBrowser(output,{args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-component-update','--disable-background-networking','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});timer=setTimeout(()=>void browser.close(),6*60000);await browser.send('Network.enable');
 const wait=s=>browser.wait(()=>browser.evaluate(s));if(!wardrobeOnly){await browser.navigate(base+'/__standard-player');
 await wait("Boolean(document.querySelector('[data-hero=adventurer]'))");assert.equal(await browser.evaluate("document.querySelector('[data-hero=corsair]').hidden"),true);
 await browser.screenshot('01-standard-player-selection');await browser.evaluate("document.querySelector('[data-hero=adventurer]').click();document.querySelector('[data-confirm-hero]').click()");
 await wait("Boolean(window.game?.state?.crew?.find(a=>a.id===game.session?.seatId))");report.default=await browser.evaluate('game.state.crew.find(a=>a.id===game.session.seatId).heroId');assert.equal(report.default,'adventurer');
 console.log('Player entered');await browser.screenshot('02-standard-player-p45');console.log('P45 captured');
 report.rig=await browser.evaluate("(()=>{const a=game.renderer.outfitPainter;return a.library.assets.get('adventurer').mesh.skeleton.bones.map(b=>b.name)})()");assert.equal(report.rig.length,21);console.log('Rig verified');
 report.colors=await browser.evaluate(`(()=>{const p=game.renderer.outfitPainter,actor={heroId:'adventurer',facing:-Math.PI/2,character:{outfit:{looktype:128,head:78,body:125,legs:125,feet:95,addons:0}}},result=[];
   const draw=(a,title)=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=256;canvas.dataset.review='';canvas.setAttribute('aria-label',title);let panel=document.querySelector('#color-review');if(!panel){panel=document.createElement('div');panel.id='color-review';panel.style='position:fixed;inset:80px 0 auto;z-index:9999;background:#102431;display:flex;flex-wrap:wrap';document.body.append(panel);}panel.append(canvas);p.preview(canvas.getContext('2d'),a,256,256);return Array.from(canvas.getContext('2d').getImageData(0,0,256,256).data);};
   const original=draw(actor,'Original warrior');for(const key of ['head','body','legs','feet']){const a=structuredClone(actor);a.character.outfit[key]=key==='head'?113:78;const data=draw(a,key);let changed=0;for(let i=0;i<data.length;i+=4)if(data[i]!==original[i]||data[i+1]!==original[i+1]||data[i+2]!==original[i+2])changed++;result.push({key,changed});}return result;})()`);
 for(const c of report.colors)assert.ok(c.changed>10,c.key+' visibly recolors');
 await browser.screenshot('03-four-color-previews');
 await browser.evaluate("document.querySelector('#color-review').remove();game.renderer.setCameraMode('third')");await wait("Boolean(game.renderer.perspective)||Boolean(game.renderer.cameraFailed)");assert.equal(await browser.evaluate('Boolean(game.renderer.cameraFailed)'),false);await browser.screenshot('04-standard-player-3d');console.log('3D captured');
 }
 await browser.navigate(base+'/');await wait("Boolean(document.querySelector('#local-outfit:not(:disabled)'))");
 await browser.evaluate("document.querySelector('#local-outfit').click()");await wait("Boolean(document.querySelector('.outfit-wardrobe[open] [data-save]:not(:disabled)'))");
 await browser.evaluate("for(const [key,value]of Object.entries({head:113,body:78,legs:94,feet:38})){const s=document.querySelector('[data-color='+key+']');s.value=String(value);}document.querySelector('[data-color=head]').dispatchEvent(new Event('change',{bubbles:true}))");
 await wait("Boolean(document.querySelector('.outfit-wardrobe[open] [data-save]:not(:disabled)'))");assert.equal(await browser.evaluate("document.querySelectorAll('[data-addon]').length"),0);await browser.screenshot('05-tibiaweb-colors-and-warrior');console.log('Wardrobe rendered');
 await browser.evaluate("document.querySelector('.outfit-wardrobe [data-save]').click()");await wait("!document.querySelector('.outfit-wardrobe[open]')");
 report.savedOutfit=await browser.evaluate("JSON.parse(sessionStorage.getItem('pirates.local.captain')).character.outfit");assert.deepEqual(report.savedOutfit,{looktype:128,head:113,body:78,legs:94,feet:38,addons:0});
 await browser.evaluate("document.querySelector('#local-outfit').click()");await wait("Boolean(document.querySelector('.outfit-wardrobe[open] [data-save]:not(:disabled)'))");
 assert.deepEqual(await browser.evaluate("Object.fromEntries([...document.querySelectorAll('[data-color]')].map(s=>[s.dataset.color,Number(s.value)]))"),{head:113,body:78,legs:94,feet:38});report.wardrobeSaved=true;
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);report.passed=true;console.log(JSON.stringify({passed:true,colors:report.colors,rigBones:report.rig?.length}));
}catch(error){report.failure=error.stack;report.errors=browser?.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{clearTimeout(timer);await browser?.close();host.closeAllConnections();if(host.listening)await new Promise(ok=>host.close(ok));await app.close();await writeFile(resolve(output,wardrobeOnly?'wardrobe-report.json':'report.json'),JSON.stringify(report,null,2));}
