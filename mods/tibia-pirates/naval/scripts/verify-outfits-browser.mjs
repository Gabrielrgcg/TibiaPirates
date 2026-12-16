import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPiratesDev} from '../../dev.mjs';
import {OUTFIT_MODELS} from '../src/outfit-catalog.mjs';

const output=resolve(process.argv[2]??'build/outfit-models-review');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=await createPiratesDev({directory:resolve(output,'private-dev')}),address=await app.listen(0),base='http://127.0.0.1:'+address.port;
let browser;const errors=[],checks=[];
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const page=await browser.newPage({viewport:{width:1366,height:900}});page.setDefaultTimeout(45000);page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{if(message.type()==='error'&&/Shader Error|VALIDATE_STATUS|WebGLProgram/.test(message.text()))errors.push(message.text());});
 await page.goto(base);await page.locator('#local-outfit').waitFor();const home=await page.locator('.pirates-home').boundingBox();assert.ok(home.height>600,'local lobby retains the full playable viewport below the captain toolbar');await page.evaluate(async()=>{const m=await import('/pirates/modules/naval/src/outfit-models.mjs'),update=m.OutfitModelInstance.prototype.update;m.OutfitModelInstance.prototype.update=function(...args){window.outfitInspected=this;return update.apply(this,args);};});await page.locator('#local-outfit').click();await page.waitForFunction(()=>!document.querySelector('.outfit-wardrobe [data-save]').disabled);
 const hash=()=>page.evaluate(()=>Object.fromEntries(['sprite','model'].map(kind=>{const c=document.querySelector('[data-'+kind+']'),px=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let h=2166136261,opaque=0;for(let i=0;i<px.length;i++){h=Math.imul(h^px[i],16777619)>>>0;if(i%4===3&&px[i])opaque++;}return [kind,{hash:h,opaque}];})));
 const wait=()=>page.waitForFunction(()=>!document.querySelector('.outfit-wardrobe [data-save]').disabled);
 const initial=await hash();assert.ok(initial.sprite.opaque>20&&initial.model.opaque>20);
 for(const color of ['head','body','legs','feet']){
  const before=await hash();await page.locator('[data-color="'+color+'"]').selectOption('94');await wait();const after=await hash();assert.notEqual(before.sprite.hash,after.sprite.hash,color+' native recolor');assert.notEqual(before.model.hash,after.model.hash,color+' model recolor');checks.push({color,native:true,model:true});
 }
 const requested=process.env.OUTFIT_QA_LOOKTYPES?.split(',').map(Number),selected=Object.values(OUTFIT_MODELS).filter(o=>!requested||requested.includes(o.looktype));
 for(const o of selected){
  await page.locator('[data-look]').selectOption(String(o.looktype));await wait();for(const input of await page.locator('[data-addon]').all())if(await input.isEnabled()&&await input.isChecked()){await input.uncheck();await wait();}const baseHash=await hash();assert.ok(baseHash.model.opaque>20,o.family+' model visible');assert.ok(baseHash.sprite.opaque>20,o.family+' sprite visible');
  const addons=page.locator('[data-addon]');for(let i=0;i<2;i++)if(await addons.nth(i).isEnabled()){await addons.nth(i).check();await wait();const state=await page.evaluate(slot=>({selected:outfitInspected.outfitUniforms.addons.value.toArray()[slot-1],vertices:Array.from(outfitInspected.mesh.geometry.attributes.outfitLayer.array).filter(n=>n===slot).length}),i+1);assert.equal(state.selected,1);assert.ok(state.vertices>0,o.looktype+' bound addon geometry '+(i+1));}
  checks.push({looktype:o.looktype,family:o.family,sex:o.sex,...await hash()});
  if([128,134,147].includes(o.looktype))await page.locator('[data-model]').screenshot({path:resolve(output,o.looktype+'-model.png')});
  console.log('Verified outfit '+o.looktype+' '+o.family+' '+o.sex);
 }
 await page.locator('[data-look]').selectOption('134');await wait();await page.locator('[data-color="body"]').selectOption('94');await wait();await page.locator('[data-addon="1"]').check();await wait();await page.locator('[data-addon="2"]').check();await wait();
 await page.screenshot({path:resolve(output,'wardrobe-local-only.png')});await page.locator('[data-save]').click();await page.waitForFunction(()=>!document.querySelector('.outfit-wardrobe').open);
 const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('pirates.local.captain')));assert.equal(saved.character.outfit.looktype,134);assert.equal(saved.character.outfit.body,94);assert.equal(saved.character.outfit.addons,3);
 // Enter normally from the local lobby with the selected appearance, then switch camera and move.
 await page.goto(base+'/training');await page.locator('[data-hero="corsair"]').click();await page.locator('[data-confirm-hero]').click();
 await page.waitForFunction(()=>document.querySelector('.sw-character-mode canvas'));
 await page.evaluate(async()=>{const m=await import('/pirates/modules/naval/src/renderer.mjs'),draw=m.ShipWarsRenderer.prototype.drawFrame;m.ShipWarsRenderer.prototype.drawFrame=function(...args){window.outfitReviewRenderer=this;return draw.apply(this,args);};});
 await page.waitForFunction(()=>window.outfitReviewRenderer?.state?.crew?.some(a=>a.character?.outfit.looktype===134));
 const game=await page.evaluate(async()=>{const r=outfitReviewRenderer,a=r.state.crew.find(a=>a.id===r.selected),before=r.outfitPainter.renders;r.setCameraMode('third');await new Promise(ok=>setTimeout(ok,1200));return {outfit:a.character.outfit,mode:r.cameraController.mode,perspective:r.perspectiveActive,modelId:r.outfitPainter.entries.get(a.id)?.instance.heroId,rendered:r.outfitPainter.renders>before};});
 assert.equal(game.modelId,'outfit:134');assert.equal(game.perspective,true);assert.equal(game.outfit.body,94);assert.ok(game.rendered);
 await page.locator('.sw-ocean').focus();await page.keyboard.down('a');await page.waitForTimeout(100);await page.keyboard.up('a');
 await page.waitForFunction(()=>{const r=outfitReviewRenderer,a=r.state.crew.find(a=>a.id===r.selected);return !a.water&&!a.dead&&!r.cameraController.ragdoll;});
 await page.evaluate(()=>{const r=outfitReviewRenderer,s=r.outfitPainter.sprites,draw=s.draw.bind(s);window.nativeOutfitDraws=0;s.draw=(...args)=>{const rendered=draw(...args);if(rendered)nativeOutfitDraws++;return rendered;};r.setCameraMode('p45');});
 try{await page.waitForFunction(()=>nativeOutfitDraws>0&&!outfitReviewRenderer.perspectiveActive,{},{timeout:12000});}
 catch(error){console.log('P45 diagnostic',await page.evaluate(()=>{const r=outfitReviewRenderer,a=r.state.crew.find(a=>a.id===r.selected),s=r.outfitPainter.sprites;return {mode:r.cameraController.mode,ragdoll:r.cameraController.ragdoll,pose:r.cameraPose,water:a.water,dead:a.dead,local:a.local,painterError:r.outfitPainter.error?.message,spriteError:s.error?.message,frames:s.frames.size,pending:s.pending.size,nativeDraws:nativeOutfitDraws,latest:[...(s.latest?.keys()??[])]};}));throw error;}
 const loop=await page.evaluate(()=>{const r=outfitReviewRenderer;return {mode:r.cameraController.mode,nativeSpriteDraws:nativeOutfitDraws,outfit:r.state.crew.find(a=>a.id===r.selected).character.outfit};});assert.equal(loop.mode,'p45');assert.deepEqual(loop.outfit,game.outfit);
 await page.setViewportSize({width:390,height:844});await page.goto(base);await page.locator('#local-outfit').click();await wait();assert.equal(await page.evaluate(()=>{const d=document.querySelector('.outfit-wardrobe');return d.scrollWidth<=d.clientWidth;}),true);
 assert.deepEqual(errors,[]);const report={passed:true,outfits:selected.length,checks,game,loop,errors};await writeFile(resolve(output,'browser-verification.json'),JSON.stringify(report,null,2));console.log('PASS: outfits, colors, addons, local save, in-game perspective and P45 return.');
}finally{await browser?.close();await app.close();}
