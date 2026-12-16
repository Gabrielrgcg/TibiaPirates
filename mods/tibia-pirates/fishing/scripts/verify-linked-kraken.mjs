import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {createFishingServer} from '../server.mjs';import {krakenReviewExpedition} from './preview-kraken-encounter.mjs';
const output=resolve(process.argv[2]??'build/kraken-rig/carry');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createFishingServer({development:true,expeditionFactory:krakenReviewExpedition}),address=await app.listen(0);
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??'chrome',headless:true});
const errors=[],summary=values=>{const a=values.sort((a,b)=>a-b);return Object.fromEntries([['p50',.5],['p95',.95],['p99',.99]].map(([k,p])=>[k,a[Math.min(a.length-1,Math.floor(a.length*p))]??null]));};
try{
 const page=await browser.newPage({viewport:{width:1500,height:1000}});page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(`http://127.0.0.1:${address.port}/?encounter-review=1`);
 await page.getByRole('button',{name:'Ready to sail',exact:true}).click();await page.getByRole('button',{name:'Cast off →',exact:true}).click();
 const room=[...app.rooms.values()][0],world=room.match,actor=world.crew.find(a=>a.playerId),report=[];
 await page.evaluate(async()=>{
  const prototype=(await import('/modules/fishing/src/renderer.mjs')).FishingRenderer.prototype,frame=prototype.frame;
  globalThis.__linkedStats={frames:[],intervals:[],rasters:[],last:null};
  prototype.frame=function(now,...args){globalThis.__linkedRenderer=this;const s=globalThis.__linkedStats,start=performance.now();if(s.last!==null)s.intervals.push(now-s.last);s.last=now;this.painter.onRaster=ms=>s.rasters.push(ms);const result=frame.call(this,now,...args);s.frames.push(performance.now()-start);return result;};
 });
 const until=async(fn,ms=10000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await page.waitForTimeout(40);}throw Error('Timed out: '+fn.toString());};
 let warned=false,shipHeld=false,playerHeld=false;
 await until(()=>{const arms=[...world.krakens.values()][0].arms;warned ||=arms.some(a=>a.state==='warning');shipHeld ||=arms.some(a=>a.state==='holding');playerHeld ||=actor.krakenMotion?.kind==='carried';return warned&&shipHeld&&playerHeld;},18000);
 for(const [mode,button]of [['opening','Reset 3 opening arms'],['linked','Reset linked Kraken']]){
  await page.getByRole('button',{name:button,exact:true}).click();assert.equal([...world.krakens.values()][0].arms.length,mode==='opening'?3:8);
  await page.getByRole('button',{name:'Boat + player holds',exact:true}).click();const arm=world.krakens.heldPlayer(actor.id,world.time);assert.ok(arm&&arm.state==='carrying');
  await until(()=>page.evaluate(id=>{const r=globalThis.__linkedRenderer,key=r?.waterBodies.latest.get('arm:'+id),f=r?.waterBodies.frames.get(key);return Boolean(f?.pose?.clip==='linked'&&f.pixels.some((n,i)=>i%4===3&&n));},arm.id));
  await page.waitForTimeout(250);
  const glue=await page.evaluate(id=>{const r=globalThis.__linkedRenderer,a=r.viewState.crew.find(a=>a.id===id),p=r.crewPosition(a,r.viewShips[0],1),screen=r.project(p.x,p.y,p.z);return {x:screen.x-r.width/2,y:screen.y-r.height*.53-r.camera.offsetY,kind:a.krakenMotion.kind,memory:r.waterBodies.stats()};},actor.id);
  assert.ok(Math.abs(glue.x)<2&&Math.abs(glue.y)<2,'camera must center actual displayed held body');
  await page.screenshot({path:resolve(output,mode+'-carry.jpg'),type:'jpeg',quality:82});
  const local={...actor.local};await page.getByRole('button',{name:'Play',exact:true}).click();await page.keyboard.down('d');await page.waitForTimeout(200);await page.keyboard.up('d');assert.deepEqual(actor.local,local);
  for(let i=0;i<3;i++)world.hitTentacle(arm.id);await until(()=>actor.krakenMotion?.mode==='drop');
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  const throws=[];
  for(const target of ['ship','sea']){
   await page.getByRole('button',{name:target==='ship'?'Throw through ship':'Throw across sea',exact:true}).click();const carrying=world.krakens.heldPlayer(actor.id,world.time);assert.equal(carrying.state,'whipping');assert.equal(carrying.throwPlan.mode,target);
   await page.waitForTimeout(300);await page.screenshot({path:resolve(output,mode+'-whip-'+target+'.jpg'),type:'jpeg',quality:82});
   const launchAt=world.time;await page.getByRole('button',{name:'Play',exact:true}).click();await until(()=>actor.krakenMotion?.kind==='thrown');let spin=false,bounces=0,fast=false;
   const end=Date.now()+14000;let captured=false;
   while(Date.now()<end&&actor.krakenMotion){const m=actor.krakenMotion;spin ||=Math.abs(m.angle)>.5;bounces=Math.max(bounces,m.bounces);fast ||=m.bounces>0&&Math.hypot(m.vx,m.vy)>25;
    if(!captured&&Math.abs(m.angle)>.5){captured=true;room.developmentPaused=true;await page.getByRole('button',{name:'Pause',exact:true}).click();
     await until(()=>page.evaluate(id=>globalThis.__linkedRenderer?.viewState.crew.find(a=>a.id===id)?.krakenMotion?.kind==='thrown',actor.id));await page.waitForTimeout(200);
     const body=await page.evaluate(id=>{const r=globalThis.__linkedRenderer,a=r.viewState.crew.find(a=>a.id===id),w=r.crewPosition(a,r.viewShips[0],1),p=r.project(w.x,w.y,w.z);return {kind:a.krakenMotion?.kind,angle:w.angle,x:p.x-r.width/2,y:p.y-r.height*.53-r.camera.offsetY};},actor.id);
     assert.equal(body.kind,'thrown');assert.ok(Math.abs(body.angle)>.1&&Math.abs(body.x)<2&&Math.abs(body.y)<2);await page.screenshot({path:resolve(output,mode+'-flight-'+target+'.jpg'),type:'jpeg',quality:82});await page.getByRole('button',{name:'Play',exact:true}).click();
    }await page.waitForTimeout(25);
   }
   assert.ok(spin,'body must rotate during flight');const impacts=world.events.filter(e=>e.type==='kraken-player-impact'&&e.actorId===actor.id&&e.time>=launchAt);
   if(target==='ship'){assert.equal(impacts.length,2);assert.equal(new Set(impacts.map(e=>e.objectId)).size,2);}else{assert.ok(bounces>=2&&fast);assert.ok(actor.dead&&actor.water);await until(()=>!actor.dead,8000);}
   throws.push({target,spin,bounces,fast,objects:impacts.map(e=>e.objectId)});await page.getByRole('button',{name:'Pause',exact:true}).click();
  }
  report.push({mode,glue,throws});
 }
 await page.getByRole('button',{name:'Boat + player holds',exact:true}).click();await page.waitForTimeout(350);await page.evaluate(()=>globalThis.__linkedRenderer.waterBodies.gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext());await page.waitForTimeout(500);await page.screenshot({path:resolve(output,'canvas-carry.jpg'),type:'jpeg',quality:82});
 const memory=await page.evaluate(()=>globalThis.__linkedRenderer.waterBodies.stats());assert.equal(memory.gpu,false);assert.ok(memory.textureBytes<=32*2**20&&memory.atlasBytes<=16*2**20);
 const stats=await page.evaluate(()=>globalThis.__linkedStats);assert.deepEqual(errors,[]);
 const result={passed:true,normal:{warned,shipHeld,playerHeld},report,errors,frameCpuMs:summary(stats.frames.slice(30)),displayIntervalMs:summary(stats.intervals.slice(30)),workerRasterMs:summary(stats.rasters.slice(10)),samples:{frames:stats.frames.length,rasters:stats.rasters.length},memory};
 await writeFile(resolve(output,'browser-results.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}catch(error){await writeFile(resolve(output,'failure.txt'),error.stack+'\n');throw error;}finally{await browser.close();await app.close();}
