import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {parseMonster} from '../native-data.mjs';
import {mintWorldTicket} from '../tickets.mjs';

const output=resolve(process.argv[2]??'build/creature-model-review');
await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now());
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
const {world,store}=app.world,report={};
let browser;
try{
  const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
  const account='creature-review',player=store.createCharacter(account,{name:'Creature Mariner',sex:'male'});
  const walkable=p=>world.land.support(p)?.floor===7&&world.land.clearance(p);
  let point,spawn;
  for(let x=193.5;x<=216.5&&!point;x++)for(let y=369.5;y<=379.5&&!point;y++){
    const p={x,y,z:1.205};
    if(!Array.from({length:9},(_,i)=>({...p,y:y+i})).every(walkable))continue;
    if(![-1.8,0,1.8].every(dx=>walkable({...p,x:x+dx,y:y+2.8})))continue;
    if(world.content.npcs.some(n=>n.role==='healer'&&Math.hypot(n.point.x-x,n.point.y-y)<8))continue;
    if(world.land.ray({...p,z:p.z+.6},{...p,y:y+8,z:p.z+.6}))continue;
    point=p;spawn={...p,y:y+7};
  }
  assert(point,'open street for the encounter');
  store.change(account,player.id,c=>{c.position=point;});
  const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
  const ticket=mintWorldTicket({account,scope:'world',characterId:player.id},secret,Math.floor(Date.now()/1000));
  const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();
  assert(entry.token);
  browser=await reviewBrowser(output,{profileDirectory:resolve(output,'chromium'),commandTimeoutMs:90000});
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await browser.navigate(base+'/');
  await browser.wait(()=>browser.evaluate("!!document.querySelector('.world-login')"));
  await browser.evaluate(`import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(player.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.loadError=e.message);true`);
  await browser.wait(()=>browser.evaluate("(()=>{if(window.loadError)throw Error(loadError);return !!window.qa})()"));
  await browser.evaluate("qa.renderer.setCameraMode('third')");
  await browser.evaluate("const r=qa.renderer;r.skyMode='day';r.cameraController.yaw=.28;r.cameraController.distance=4;r.cameraController.pitches.third=.28;true");
  await browser.wait(()=>browser.evaluate("qa.renderer.perspectiveActive&&!qa.renderer.cameraController.transition"));
  const sector=Math.floor(spawn.x/32)+':'+Math.floor(spawn.y/32)+':7';
  const spawns=world.spawnIndex.get(sector)??[];world.spawnIndex.set(sector,spawns);
  if(process.argv.includes('--mainland')||process.argv.includes('--rookgaard')){
    const {verifyMovement}=await import('./creature-movement-review.mjs');
    let roster;
    if(process.argv.includes('--mainland')){
      const {mainlandCreatures}=await import('../test/fixtures/mainland-creature-models.mjs');
      roster=mainlandCreatures.map(([id,name,move])=>[name,move,id]);
    }
    await verifyMovement({world,spawns,spawn,browser,report,roster});
  }else await verifyOriginals({spawns,spawn,point,player});

  assert.deepEqual(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text),[]);
}catch(error){
  report.error=error.stack;process.exitCode=1;console.error(error);
  if(browser)console.log(await browser.evaluate("({error:window.loadError,mode:window.qa?.renderer.cameraController.mode,subject:window.subject,clip:window.rig?.()?.action?.getClip().name,actor:window.qa?.state.monsters.find(m=>m.id===window.subject),visible:window.qa?.renderer.perspective?.crews.get(window.subject)?.visible})").catch(()=>null));
}finally{
  await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();await app.close();
}

async function verifyOriginals({spawns,spawn,point,player}){
  const lineup=[];
  for(const [looktype,name,move,bones] of [
    [55,'Behemoth','Walk',['LeftFoot','RightFoot']],
    [17,'Bonelord','Move',['LeftUpperEye','LeftLowerEye','RightUpperEye','RightLowerEye']],
    [26,'Rotworm','Crawl',Array.from({length:8},(_,i)=>'Ring'+(i+1))]
  ]){
    const def=[...world.species.values()].find(d=>d.looktype===looktype)??parseMonster(await readFile(new URL('../../../../third_party/tfs/data/monster/monsters/behemoth.xml',import.meta.url),'utf8'),new Map());
    assert.equal(def.looktype,looktype);
    // A slow, harmless chase leaves enough time to capture the real simulation on software WebGL.
    const review={...def,hostile:false,speed:50,range:2,attacks:[],defenses:[],summons:[]};
    world.species.set(def.id,review);
    const id='review-'+name,s={...spawn,id,type:def.id,floor:7,respawn:60};
    spawns.push(s);
    await browser.evaluate(`window.subject=${JSON.stringify(id)};window.rig=()=>qa.renderer.outfitPainter.creatureModels.instances.get(subject);true`);
    const phase=async(clip,moving)=>{
      await browser.wait(()=>browser.evaluate(`rig()?.action.getClip().name==='${clip}'&&qa.state.monsters.find(m=>m.id===subject)?.moving===${moving}&&!!qa.renderer.perspective.crews.get(subject)?.visible&&!!rig()?.key?.startsWith('${clip}:')`));
    };
    await phase('Idle',false);
    await browser.screenshot(name+'-idle');
    const original={x:world.monsters.get(id).x,y:world.monsters.get(id).y};
    review.hostile=true;
    await phase(move,true);
    const samples=await browser.evaluate(`(async()=>{
      const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),e=rig(),samples=[];
      let skin;e.mesh.traverse(n=>{if(n.isSkinnedMesh)skin=n});
      for(let i=0;i<35;i++){
        if(e.action.getClip().name!==${JSON.stringify(move)})break;
        e.mesh.updateMatrixWorld(true);
        const rotations=${JSON.stringify(bones)}.map(n=>{const b=skin.skeleton.getBoneByName(n);
          return [...b.getWorldPosition(new T.Vector3()).toArray(),...b.getWorldQuaternion(new T.Quaternion()).toArray()];});
        skin.computeBoundingBox();const bounds=skin.boundingBox.clone().applyMatrix4(skin.matrixWorld);
        const m=qa.state.monsters.find(m=>m.id===subject);
        samples.push({t:e.action.time,rotations,bottom:bounds.min.y,top:bounds.max.y,yaw:e.mesh.rotation.y,heading:m.heading});
        if(samples.length>=4&&samples.at(-1).t<samples.at(-2).t)break;
        await new Promise(ok=>setTimeout(ok,75));
      }return samples;
    })()`);
    assert(samples.length>2);
    const motion=bones.map((_,i)=>Math.max(...samples.map(s=>Math.hypot(...s.rotations[i].map((v,j)=>v-samples[0].rotations[i][j])))));
    assert(motion.every(delta=>delta>.005),'each named limb or ring moves');
    assert(samples.every(s=>Math.abs(s.yaw-s.heading-Math.PI/2)<.02));
    assert(samples.some((s,i)=>i&&s.t<samples[i-1].t),'movement clip looped during pursuit');
    await browser.screenshot(name+'-moving');
    await phase('Idle',false);
    await browser.screenshot(name+'-stopped');
    const m=world.monsters.get(id),distance=Math.hypot(m.x-original.x,m.y-original.y);
    assert(distance>3,'simulation moved the creature');
    report[name]={looktype,clips:['Idle',move,'Idle'],bones,motion,distance,
      bottom:[Math.min(...samples.map(s=>s.bottom)),Math.max(...samples.map(s=>s.bottom))],
      top:Math.max(...samples.map(s=>s.top)),heading:m.heading};
    const [low,high]=report[name].bottom;
    assert(name==='Bonelord'?low>.15&&high<.45:Math.abs(low)<.025&&Math.abs(high)<.025);
    console.log(name,JSON.stringify(report[name]));
    spawns.splice(spawns.indexOf(s),1);world.removeMonster(id);
    lineup.push({...s,id:'lineup-'+name,x:point.x+(lineup.length-1)*1.8,y:point.y+2.8});
    review.hostile=false;
  }
  spawns.push(...lineup);
  await browser.wait(()=>browser.evaluate("qa.state.monsters.filter(m=>m.id.startsWith('lineup-')).length===3"));
  for(const {id} of lineup)world.monsters.get(id).heading=-Math.PI/2;
  await browser.evaluate("qa.renderer.cameraController.yaw=.48;true");
  for(const camera of ['third','aligned']){
    if(camera==='aligned')world.place(world.active(player.id),{...point,y:point.y+2});
    await browser.evaluate(`qa.renderer.setCameraMode('${camera}')`);
    await browser.wait(()=>browser.evaluate(`(()=>{
      const r=qa.renderer;return !r.cameraController.transition&&r.perspectiveActive&&
        qa.state.monsters.filter(m=>m.id.startsWith('lineup-')).every(m=>{
          const e=r.outfitPainter.creatureModels.instances.get(m.id);
          if(!e||Math.abs(m.heading+Math.PI/2)>.001||!r.perspective.crews.get(m.id)?.visible)return false;
          const top=r.perspective.project({...m,z:m.z+e.asset.top});
          return top.y>8&&Math.abs(e.mesh.rotation.y)<.001&&e.key?.startsWith('Idle:');
        });
    })()`));
    await new Promise(ok=>setTimeout(ok,500));
    await browser.screenshot('creatures-'+camera);
  }
}
