import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createCoastPreview} from './preview-coast.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {shipObjects} from '../../naval/src/naval-core.mjs';

const output=resolve(process.argv[2]??'build/coastal-review');await mkdir(output,{recursive:true});
const profile=JSON.parse(await readFile('assets/map/coasts/thais.json','utf8'));
const app=createCoastPreview({profile,expeditionFactory:options=>{
 const w=new FishingExpedition({...options,bots:false,seed:860,coastalMap:profile,oceanEffects:{waves:[],vortex:null}});
 w.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});return w;
}});
const report={checks:[],fixture:'Isolated calm-water map check; ordinary harbor, walking, station, helm-bot sailing orders and bank inputs. No ship/creature/clock edits.'};let browser;
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE,args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading,msEdgeEntityExtraction','--disk-cache-size=1048576','--media-cache-size=1','--disable-gpu-shader-disk-cache']});
 const wait=expression=>browser.wait(()=>browser.evaluate(expression));
 const click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))&&!document.querySelector(${JSON.stringify(selector)}).disabled`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const key=async(key,down=true)=>browser.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key,code:key.startsWith('Arrow')?key:'Key'+key.toUpperCase(),windowsVirtualKeyCode:({ArrowUp:38,ArrowDown:40})[key]??key.toUpperCase().charCodeAt(0)});
 const tap=async k=>{await key(k);await new Promise(r=>setTimeout(r,100));await key(k,false);};
 await browser.navigate('http://127.0.0.1:'+address.port+'/');await wait("window.game?.state?.phase==='harbor'");
 await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=quartermaster]');await browser.evaluate("document.querySelector('.naval-heroes[open] [data-utility]').value='glasses'");await click('[data-confirm-hero]');await click('[data-action=start]');await wait("game.state.phase==='live'");
 const world=[...app.rooms.values()][0].match,ship=world.ships[0],helm=shipObjects(ship).find(o=>o.id==='helm');assert.equal(ship.extraction.name,'Thais Port');
 await browser.evaluate(`game.transport.input({walkToX:${helm.stand.x},walkToY:${helm.stand.y}})`);
 await wait(`Math.hypot(game.state.crew.find(a=>!a.bot).local.x-(${helm.stand.x}),game.state.crew.find(a=>!a.bot).local.y-(${helm.stand.y}))<.6`);
 await browser.evaluate('game.renderer.canvas.focus()');await tap('e');await wait("game.state.crew.find(a=>!a.bot).stationId==='helm'");
 await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1438,y:450});await new Promise(r=>setTimeout(r,1500));await browser.screenshot('01-thais-p45');await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:720,y:450});await browser.evaluate('game.renderer.followPlayer()');
 await tap('c');await wait("game.renderer.cameraPose?.mode==='third'&&game.renderer.cameraPose.opacity===1");
 await wait('game.renderer.perspective.coast?.world.ready');
 await browser.evaluate('game.renderer.cameraController.yaw=-Math.PI/2;game.renderer.cameraController.pitches.third=.18;game.renderer.cameraController.distance=10');await new Promise(r=>setTimeout(r,700));await browser.screenshot('02-thais-third');
 report.render=await browser.evaluate('({chunks:game.renderer.perspective.coast.chunks.length,bufferBytes:game.renderer.perspective.coast.bytes,profileBytes:JSON.stringify(game.state.map.coast).length})');
 await tap('e');await wait("game.state.crew.find(a=>!a.bot).stationId===null");
 const navigator=world.crew.find(a=>a.bot);
 const sail=async(x,y)=>browser.evaluate(`game.transport.command('order',${JSON.stringify({actorId:navigator.id,order:{job:'sail',x,y}})})`);
 await sail(ship.extraction.x-45,ship.extraction.y);console.log('Coast route: ordinary helm-bot departure order');
 await wait('game.state.ships[0].extraction.left&&Math.hypot(game.state.ships[0].x-game.state.ships[0].extraction.x,game.state.ships[0].y-game.state.ships[0].extraction.y)>32');
 report.checks.push({departedAt:world.time,distance:Math.hypot(ship.x-ship.extraction.x,ship.y-ship.extraction.y)});
 await sail(ship.extraction.x,ship.extraction.y);console.log('Coast route: ordinary return order');
 await wait('game.state.ships[0].extraction.ready>=2');console.log('Coast route: harbor dwell satisfied; confirming bank');await browser.screenshot('03-ready-to-dock');await click('[data-action=bank]');await click('[data-action=confirm-bank]');await wait("game.state.phase==='finished'");await browser.screenshot('04-returned');
 report.checks.push({returnedAt:world.time,result:world.result.reason,port:ship.extraction.name});assert.equal(world.result.reason,'returned');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;if(browser){report.ui=await browser.evaluate('document.body.textContent.slice(-1600)').catch(()=>null);report.state=await browser.evaluate('window.game&&({ship:game.state.ships[0],actor:game.state.crew.find(a=>!a.bot)})').catch(()=>null);await browser.screenshot('failure').catch(()=>{});}throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
