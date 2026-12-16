import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/boss-defeat');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})}),results=[];
const wait=async predicate=>{const at=Date.now();while(Date.now()-at<45000){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Cutscene verification timed out');};
try{
 for(const {index,viewMode} of [{index:0,viewMode:'third'},{index:5,viewMode:'p45'},{index:0,viewMode:'fallback'}]){
  const store=new BountyStore(),errors=[],identity='defeat-review-'+index+'-'+viewMode;
  let profile=store.createCampaign(identity,1);
  for(let previous=0;previous<index;previous++)profile=store.clearCampaign(identity,profile.id,previous,'standard','defeat-fixture-'+previous).profile;
  const startingGold=profile.gold;
  const app=createShipWarsServer({entryPage:'/web/bounties.html',snapshotRate:15,allowRestart:false,authenticate:()=>({playerId:identity,name:'Cutscene reviewer'}),matchFactory:()=>{
   const w=new BountyCampaign({store,index,profile});w.bots=false;
   Object.assign(w.ships[0],{x:600,y:96,heading:0});Object.assign(w.ships[1],{x:650,y:108,heading:Math.PI});
   const step=w.step.bind(w);w.step=dt=>{if(w.campaignPhase==='boss-defeat')step(dt);};return w;
  }});
  const address=await app.listen(0),page=await browser.newPage({viewport:index===5?{width:390,height:844}:{width:1100,height:800}});page.setDefaultTimeout(45000);
  let acknowledgement;
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  try{
   await page.route('**/api/campaign',route=>{if(route.request().postDataJSON().action==='defeat-camera-ready'&&!acknowledgement){acknowledgement=route;return;}return route.continue();});
   await page.goto(`http://127.0.0.1:${address.port}/`);
   await page.evaluate(async()=>{
    const {PerspectiveRenderer}=await import('/fishing/src/perspective-renderer.mjs'),render=PerspectiveRenderer.prototype.render;
    window.cutsceneFrames=[];
    const {ShipWarsRenderer}=await import('/src/renderer.mjs'),nativeFrame=ShipWarsRenderer.prototype.frame;
    ShipWarsRenderer.prototype.frame=function(...args){const result=nativeFrame.apply(this,args);window.cutsceneRenderer=this;if(this.cinematicTarget&&this.cinematicZoom!=null)window.cutsceneFrames.push({time:performance.now(),x:this.camera.x,y:this.camera.y,zoom:this.camera.zoom,sinking:this.state.ships[1].sinking});return result;};
    PerspectiveRenderer.prototype.render=function(frame,pose){const time=performance.now(),result=render.call(this,frame,pose);window.cutsceneRenderer=this.host;if(this.host.cinematicView){window.cutsceneFrames.push({time,x:this.camera.position.x,y:this.camera.position.y,z:this.camera.position.z,fov:this.camera.fov,sinking:frame.ships[1].sinking,stage:frame.state.campaign.defeatCutscene.stage});if(window.cutsceneFrames.length>700)window.cutsceneFrames.shift();}return result;};
   });
   await page.locator('#load-campaign').click();await page.locator('[data-slot="1"]').click();await page.locator('.cp-harbor').waitFor();
   app.match.campaignPhase='combat';Object.assign(app.match.ships[0],{x:600,y:96,heading:0});Object.assign(app.match.ships[1],{x:650,y:108,heading:Math.PI});
   await page.waitForFunction(()=>document.querySelector('.pirates-hud')&&!document.querySelector('.cp-screen'));
   if(viewMode!=='p45'){await page.locator('.sw-ocean').focus();await page.keyboard.press('c');await page.waitForFunction(()=>window.cutsceneRenderer?.cameraController.mode==='third');}
   if(viewMode==='fallback'){await page.evaluate(()=>window.cutsceneRenderer.perspective.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());await page.waitForFunction(()=>window.cutsceneRenderer.cameraFailed);}
   const boss=app.match.ships[1];app.match.damage(boss,999999,'azure',{x:boss.x+3,y:boss.y+1});app.match.settle();
   await page.locator('.arcade-boss-defeat').waitFor();assert.notEqual(boss.phase,'sinking');assert.equal(boss.sinking,0);assert.equal(store.loadCampaign(identity,profile.id).gold,startingGold);
   await wait(()=>Boolean(acknowledgement));
   assert.equal(app.match.defeatCutscene.stage,'framing');assert.equal(boss.sinking,0);assert.equal(boss.loss,null);assert.equal(await page.locator('.arcade-run-stats').count(),0);
   const frames=await page.evaluate(()=>window.cutsceneFrames);
   assert.ok(frames.length>=8);assert.ok(viewMode==='fallback'?frames.some(f=>Math.abs(f.zoom-frames[0].zoom)>.05):frames.some(f=>f.fov>55.1&&f.fov<69.9));assert.ok(frames.at(-1).time-frames[0].time>=2800,`Rendered flyby span: ${frames.at(-1).time-frames[0].time} ms`);assert.ok(frames.every(f=>f.sinking===0));
   await page.screenshot({path:resolve(output,`act-${index+1}-${viewMode}-framed.jpg`),type:'jpeg',quality:85});
   await acknowledgement.continue();await wait(()=>boss.sinking>1);assert.equal(app.match.receipt,null);
   await page.screenshot({path:resolve(output,`act-${index+1}-sinking.jpg`),type:'jpeg',quality:85});
   await wait(()=>boss.sinking>=7);assert.equal(await page.locator('.arcade-run-stats').count(),0);
   await page.screenshot({path:resolve(output,`act-${index+1}-submerged.jpg`),type:'jpeg',quality:85});
   await page.locator('.arcade-run-stats').waitFor();assert.equal(app.match.campaignPhase,'reward');assert.ok(store.loadCampaign(identity,profile.id).gold>startingGold);assert.deepEqual(errors,[]);
   results.push({act:index+1,viewMode,framesBeforeSink:frames.length,flybyMs:frames.at(-1).time-frames[0].time,heldUntilCameraReady:true,sinkingSeconds:boss.sinking,receiptSeconds:app.match.receipt.seconds,errors});
  }catch(error){await page.screenshot({path:resolve(output,`act-${index+1}-failure.jpg`),type:'jpeg',quality:80}).catch(()=>{});console.error(JSON.stringify({act:index+1,phase:app.match.campaignPhase,scene:app.match.defeatCutscene,errors}));throw error;}finally{await page.close();await app.close();store.close();}
 }
 await writeFile(resolve(output,'report.json'),JSON.stringify({results},null,2));console.log(JSON.stringify({results,output}));
}finally{await browser.close();}
