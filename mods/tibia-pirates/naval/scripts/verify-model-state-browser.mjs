import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {createFishingServer} from '../../fishing/server.mjs';

const output=resolve(process.argv[2]??'build/test-results/model-state');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
const checks=[],errors=[];
try{
 for(const game of (process.env.MODEL_STATE_GAMES??'arcade,naval,fishing').split(',')){
  const app=game==='arcade'?createBountyCampaignServer({enabled:true,store:new BountyStore()}):game==='fishing'?createFishingServer({dataPath:':memory:',development:true,experimentalCameras:true}):createShipWarsServer({matchOptions:{seed:42,bots:false}});
  const address=await app.listen(0,'127.0.0.1'),page=await browser.newPage({viewport:{width:1100,height:800},deviceScaleFactor:game==='naval'?1.5:1});page.setDefaultTimeout(60000);
  page.on('pageerror',e=>errors.push({game,error:e.message}));
  try{
   await page.route('**/__model_review',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}.dw-perspective{position:fixed;inset:0;pointer-events:none}</style><main id="game"></main>'}));
   await page.goto(`http://127.0.0.1:${address.port}/__model_review`);
   await page.evaluate(async game=>{
    const root=game==='fishing'?'/modules/naval':'',module=await import(root+'/src/renderer.mjs'),frame=module.ShipWarsRenderer.prototype.frame;
    module.ShipWarsRenderer.prototype.frame=function(...args){window.reviewRenderer=this;return frame.apply(this,args);};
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
   await page.waitForFunction(()=>window.reviewRenderer?.state?.phase==='live');
   // Board normally; isolate only presentation state after the client is live.
   await page.evaluate(()=>{reviewRenderer.canvas.focus();});await page.keyboard.press('w',{delay:100});
   await page.evaluate(async game=>{
    const r=reviewRenderer,root=game==='fishing'?'/modules/naval':'',fishing=game==='fishing'?'/modules/fishing':'/fishing';
    const {surfaceTemplate}=await import(fishing+'/src/perspective-geometry.mjs'),{weaponModelAtPitch}=await import(root+'/src/weapon-geometry.mjs'),{damageVariant,brokenRoles}=await import(root+'/src/damage-visuals.mjs'),{createCaravelBlueprint}=await import(root+'/src/naval-core.mjs');
    const s=structuredClone(r.state),actor=s.crew.find(a=>a.id===r.selected),ship=s.ships.find(s=>s.team===actor.team),weapon=ship.cannons[0]??ship.harpoons[0],role=ship.cannons.includes(weapon)?'cannon':'harpoon';
    const object=r.objectsFor(ship).find(o=>o.id===weapon.id);actor.local={...object.stand};actor.stationId=null;actor.dead=false;actor.water=null;actor.knockdown=null;weapon.pitch=.23;
    r.walker.sample=()=>null;r.configurePresentation({adaptive:false,cinematic:false});r.snapshots.sample=()=>({state:s,before:s,alpha:1});r.update(s,r.selected,performance.now());await r.enableCameras(message=>{throw Error(message);});
    window.modelFixture={s,ship,weapon,role,component:ship.components.find(c=>c.id===weapon.id+':'+role)};
    window.modelFrames=async(n=3)=>{for(let i=0;i<n;i++){await new Promise(requestAnimationFrame);r.frame(performance.now(),1/60);}};
    window.modelCheck=()=>{
     const v=r.perspective,f=modelFixture,live=r.viewState.ships.find(s=>s.id===f.ship.id),p=createCaravelBlueprint(live).find(p=>p.objectId===f.weapon.id),roles=brokenRoles(live,p),source=r.painter.models.get(p.kind).model;
     const expected=surfaceTemplate(weaponModelAtPitch(damageVariant(p.kind,roles)??source,p.kind,.23)),actual=v.templates.get(live.id+':'+f.weapon.id)?.parts;
     const records=parts=>parts?.map(p=>({kind:p.kind,color:p.color,matrix:p.matrix.elements}));
     const submitted=[...v.batches.values()].reduce((n,b)=>n+b.owners.slice(0,b.mesh.count).filter(o=>o?.shipId===live.id&&o.object?.id===f.weapon.id).length,0);
     return {actual:records(actual),expected:records(expected),submitted,roles,templates:v.templates.size,active:r.perspectiveActive};
    };
    r.setCameraMode('third');await modelFrames(60);
   },game);
   await page.waitForFunction(()=>reviewRenderer.perspectiveActive&&reviewRenderer.cameraPose.opacity===1);
   const intact=await page.evaluate(()=>modelCheck());assert.deepEqual(intact.actual,intact.expected);assert.ok(intact.submitted>3);
   await page.screenshot({path:resolve(output,game+'-intact.jpg'),type:'jpeg',quality:85});
   const damaged=await page.evaluate(async()=>{const f=modelFixture;f.component.hp=0;f.component.destroyed=true;f.ship.damageRevision++;await modelFrames();return modelCheck();});
   assert.deepEqual(damaged.actual,damaged.expected);assert.ok(damaged.actual.length<intact.actual.length);assert.equal(damaged.submitted,damaged.actual.length);
   await page.screenshot({path:resolve(output,game+'-destroyed-third.jpg'),type:'jpeg',quality:85});
   await page.evaluate(async()=>{reviewRenderer.setCameraMode('p45');await modelFrames(60);});await page.screenshot({path:resolve(output,game+'-destroyed-p45.jpg'),type:'jpeg',quality:85});
   const repaired=await page.evaluate(async()=>{const f=modelFixture;f.component.hp=f.component.maxHp;f.component.destroyed=false;f.ship.damageRevision++;reviewRenderer.setCameraMode('third');await modelFrames(60);return modelCheck();});
   assert.deepEqual(repaired.actual,intact.actual);assert.equal(repaired.submitted,intact.submitted);
   await page.screenshot({path:resolve(output,game+'-repaired.jpg'),type:'jpeg',quality:85});
   const record={game,intact:intact.actual.length,destroyed:damaged.actual.length,repaired:repaired.actual.length,submitted:[intact.submitted,damaged.submitted,repaired.submitted],cameraSwitch:true,templates:repaired.templates};checks.push(record);console.log(JSON.stringify(record));
   await page.evaluate(()=>client.dispose());
  }finally{await page.close();await app.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await writeFile(resolve(output,'report.json'),JSON.stringify({checks,errors},null,2));}
