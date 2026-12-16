import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {createFishingServer} from '../../fishing/server.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const folder=resolve(process.argv[2]??'build/test-results/p45-navigation');await mkdir(folder,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
const checks=[],errors=[];
try{
 for(const game of (process.env.CAMERA_GAMES??'arcade,naval,fishing').split(',')){
  const app=game==='arcade'?createBountyCampaignServer({enabled:true,store:new BountyStore()}):game==='fishing'?createFishingServer({dataPath:':memory:',development:true,experimentalCameras:process.env.CAMERA_FISHING_P45_ONLY!=='1'}):createShipWarsServer({matchOptions:{seed:42,bots:false}});
  const address=await app.listen(0,'127.0.0.1'),page=await browser.newPage({viewport:{width:1360,height:860},deviceScaleFactor:game==='naval'?1.5:1});page.setDefaultTimeout(60000);
  page.on('pageerror',e=>errors.push({game,error:e.message}));page.on('console',m=>{if(m.type()==='error')errors.push({game,error:m.text()});});
  try{
   await page.route('**/__p45_review',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="game"></main>'}));
   await page.goto(`http://127.0.0.1:${address.port}/__p45_review`);
   await page.evaluate(async game=>{
    const root=game==='fishing'?'/modules/naval':'';
    const {ShipWarsRenderer}=await import(root+'/src/renderer.mjs'),frame=ShipWarsRenderer.prototype.frame;
    ShipWarsRenderer.prototype.frame=function(...args){window.cameraRenderer=this;return frame.apply(this,args);};
    const element=document.querySelector('#game');
    if(game==='arcade')window.client=(await import('/src/arcade-client.mjs')).mountBountyCampaign({element});
    else window.boarding=(game==='fishing'?import('/modules/fishing/src/client.mjs').then(m=>m.mountFishing({element})):import('/src/avatar-client.mjs').then(m=>m.mountShipWars({element}))).then(h=>window.client=h);
   },game);
   if(game==='arcade'){
    await page.locator('#board').click();await page.locator('[data-slot="1"]').click();await page.getByRole('button',{name:'Open the sea chart'}).click();await page.locator('.atlas-launch').click();
   }else await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();
   if(game==='fishing'){
    await page.waitForFunction(()=>Boolean(window.client?.state));
    if(await page.evaluate(()=>client.state.phase==='harbor')){await page.locator('[data-action="ready"]').click();await page.locator('[data-action="start"]').click();}
   }
   await page.waitForFunction(()=>{const s=window.cameraRenderer?.state;return s?.phase==='live'&&(!s.campaign||s.campaign.phase==='approach');});
   // Enter normally before isolating presentation state. Live authority/saves stay private to this server.
   await page.evaluate(()=>{const r=cameraRenderer;r.canvas.focus();r.configurePresentation({edgeScroll:true,adaptive:false,cinematic:false});r.setCameraMode('p45');});
   let walked=false;const position=()=>page.evaluate(()=>{const r=cameraRenderer;return r.state.crew.find(a=>a.id===r.selected).local;});const start=await position();
   for(const key of ['w','d','s','a']){await page.keyboard.down(key);await page.waitForTimeout(250);await page.keyboard.up(key);await page.waitForTimeout(150);const p=await position();if(Math.hypot(p.x-start.x,p.y-start.y)>.1){walked=true;break;}}
   assert.ok(walked,game+': ordinary movement');
   await page.evaluate(()=>{
    const r=cameraRenderer,s=structuredClone(r.state),a=s.crew.find(a=>a.id===r.selected);a.stationId=null;a.dead=false;a.water=null;
    r.walker.sample=()=>null;r.snapshots.sample=()=>({state:s,before:s,alpha:1});window.cameraFixture=s;r.followPlayer();
   });
   const edge=async()=>{const b=await page.evaluate(()=>{const b=cameraRenderer.canvas.getBoundingClientRect();return {x:b.right-2,y:b.top+b.height*.4};});await page.mouse.move(b.x,b.y);};
   await edge();await page.waitForFunction(()=>cameraRenderer.pan.x>.5);
   const shifted=await page.evaluate(()=>({pan:{...cameraRenderer.pan},aim:{...cameraRenderer.localAim}}));
   const bounds=await page.evaluate(()=>({width:cameraRenderer.width,height:cameraRenderer.height,u:cameraRenderer.unit*cameraRenderer.camera.zoom}));
   assert.ok(Math.abs(shifted.pan.x)<=bounds.width*.25/bounds.u+1e-6);
   const aim0=shifted.aim;await page.waitForTimeout(200);const aim1=await page.evaluate(()=>cameraRenderer.localAim);assert.ok(Math.hypot(aim1.x-aim0.x,aim1.y-aim0.y)>.001,game+': stationary edge pointer updates world aim');
   const aimError=await page.evaluate(()=>{const r=cameraRenderer,p=r.p45Controls().pointer,expected=r.aimAtCreature?r.aimAtCreature(p.x,p.y):r.aimAt(p.x,p.y);return Math.hypot(expected.x-r.localAim.x,expected.y-r.localAim.y,(expected.z??0)-(r.localAim.z??0));});assert.ok(aimError<1e-7,game+': displayed aim uses the current camera');
   await page.keyboard.press('Home');await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>cameraRenderer.pan.x),0,game+': recenter stays put until fresh pointer movement');
   await page.mouse.move(600,300);await edge();await page.waitForFunction(()=>cameraRenderer.pan.x>.5);
   await page.mouse.move(680,400);await page.waitForTimeout(1200);assert.ok(await page.evaluate(x=>Math.abs(cameraRenderer.pan.x)<x,Math.abs(shifted.pan.x)),game+': damped return');
   await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>cameraRenderer.pan.x),0);
   await page.locator('.pirates-menu summary').click();const sample=await page.evaluate(()=>cameraRenderer.p45Controls());assert.equal(sample.blocked,true);await page.locator('.pirates-menu summary').click();
   await page.keyboard.press('Escape');await page.locator('[name="waterPixelSize"]').selectOption('2');assert.equal(await page.evaluate(()=>cameraRenderer.presentation.value.waterPixelSize),2);await page.locator('[name="edgeScroll"]').uncheck();await page.screenshot({path:resolve(folder,game+'-settings.png')});await page.keyboard.press('Escape');await page.keyboard.press('Home');await edge();await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>cameraRenderer.pan.x),0);
   await page.evaluate(()=>cameraRenderer.configurePresentation({edgeScroll:true}));
   const weaponResults=await page.evaluate(async()=>{
    const r=cameraRenderer,s=cameraFixture,a=s.crew.find(a=>a.id===r.selected),ship=s.ships.find(s=>s.team===a.team),result=[];
    for(const kind of ['cannon','harpoon','mortar']){
     const station=r.objectsFor(ship).find(o=>o.kind===kind);if(!station)continue;
     a.stationId=station.id;r.frame(performance.now(),1/60);r.navigation.pointer={x:r.width-1,y:r.height/2};
     const view={width:r.width,height:r.height,unit:r.unit,zoom:r.camera.zoom,weaponRange:r.cameraWeaponRange};
     for(let i=0;i<1800;i++)r.navigation.step(1/60,view);
     const distance=Math.hypot(r.pan.x,r.pan.y),before={...r.pan};r.navigation.pointer=null;
     for(let i=0;i<120;i++)r.navigation.step(1/60,view);
     result.push({kind,range:r.cameraWeaponRange,distance,held:Math.hypot(r.pan.x-before.x,r.pan.y-before.y)});r.navigation.reset();
    }
    a.stationId=null;return result;
   });
   for(const w of weaponResults){assert.ok(Math.abs(w.range-w.distance)<1e-6);assert.equal(w.held,0);}
   const coverage=[];
   for(const viewport of [{width:1360,height:860},{width:390,height:844},{width:844,height:390}]){
    await page.mouse.move(100,100);await page.setViewportSize(viewport);await page.waitForTimeout(300);
    const c=await page.evaluate(()=>{const r=cameraRenderer;r.zoom=.01;r.frame(performance.now(),1/60);return {width:r.width/(r.unit*r.camera.zoom),height:r.height/(r.unit*r.camera.zoom),dpr:r.dpr};});
    assert.ok(c.width<=90+1e-7&&c.height<=55+1e-7);coverage.push({viewport,...c});await page.screenshot({path:resolve(folder,`${game}-${viewport.width}.jpg`),type:'jpeg',quality:80});
   }
   await page.evaluate(()=>cameraRenderer.toggleChart());await page.waitForTimeout(250);assert.equal(await page.evaluate(()=>cameraRenderer.overview),true);await page.evaluate(()=>cameraRenderer.toggleChart());
   const perspective=await page.evaluate(()=>Boolean(cameraRenderer.cameraController));
   if(perspective){await page.evaluate(()=>cameraRenderer.setCameraMode('third'));await page.waitForFunction(()=>cameraRenderer.perspectiveActive&&cameraRenderer.cameraPose.opacity===1);await page.evaluate(()=>cameraRenderer.setCameraMode('p45'));await page.waitForFunction(()=>cameraRenderer.cameraPose.opacity===0);}
   const record={game,walked,edgeScroll:true,stationaryAim:true,aimError,menuBlocked:true,optOut:true,recenter:true,weaponResults,coverage,perspectiveSwitch:perspective?'pass':'unavailable'};checks.push(record);console.log(JSON.stringify(record));
   await page.evaluate(()=>window.client.dispose());
  }finally{await page.close();await app.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await writeFile(resolve(folder,'report.json'),JSON.stringify({checks,errors},null,2));}
