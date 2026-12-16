import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const output=resolve(process.argv[2]??'build/pirates-terrain-work');await mkdir(output,{recursive:true});
if(!process.argv.includes('--child')){
 const trials=[];
 for(let trial=0;trial<3;trial++)for(const variant of trial%2?['after','before']:['before','after']){
  console.log(`trial ${trial+1}: ${variant}`);
  const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),output,'--child'],{env:{...process.env,TERRAIN_VARIANT:variant},encoding:'utf8',timeout:180000,maxBuffer:1024*1024}));
  trials.push({trial,variant,...result});await writeFile(resolve(output,'comparison.json'),JSON.stringify(trials,null,2));
 }
 for(let trial=0;trial<3;trial++){const pair=trials.filter(t=>t.trial===trial);assert.deepEqual(pair[0].outcomes,pair[1].outcomes,'terrain contacts, courses and full-world outcomes must match');}
 console.log('All paired outcome hashes match.');process.exit();
}
if(process.env.TERRAIN_VARIANT==='before')registerHooks({load(url,context,next){
 if(url.startsWith('file:')&&url.includes('/naval/src/')){const path=resolve(output,'reference',basename(fileURLToPath(url)));if(existsSync(path))return {format:'module',source:readFileSync(path,'utf8'),shortCircuit:true};}
 return next(url,context);
}});
const {resolveTerrain,advanceTerrain}=await import('../src/floating-terrain.mjs'),{seaCourse}=await import('../src/sea-navigation.mjs');
const {ShipWarsMatch}=await import('../src/simulation.mjs'),{terrainBody}=await import('../src/bounty-map.mjs');
const {BountyCampaign}=await import('../src/bounty-campaign.mjs'),{BountyStore}=await import('../src/bounty-store.mjs');
const {harpoonTerrainHit}=await import('../src/harpoon-tether.mjs'),{shoalModels}=await import('../src/shoal-models.mjs');
const {hydrateSnapshot}=await import('../src/snapshot-codec.mjs');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex'),pct=(a,p)=>a.toSorted((a,b)=>a-b)[Math.min(a.length-1,Math.floor(a.length*p))];
const stats=a=>({p50:pct(a,.5),p95:pct(a,.95),p99:pct(a,.99)}),sample=(count,run)=>{const a=[];for(let n=0;n<count+30;n++){const at=performance.now();run(n);if(n>=30)a.push(performance.now()-at);}return stats(a);};
let seed=20;Math.random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
const outcomes={},timings={};
const far=Array.from({length:1000},(_,i)=>({id:'far-'+i,x:10000+(i%100)*40,y:10000+Math.floor(i/100)*40,fixed:true,radius:2,geometry:{radius:2,polygons:[]}}));
const emptyShip={x:56,y:96,heading:0,phase:'sailing',geometry:{radius:5,polygons:[]}};
timings.farCollision=sample(600,()=>resolveTerrain([emptyShip],far));
timings.openNavigation=sample(600,()=>seaCourse(emptyShip,{x:300,y:96},far,{width:768,height:192}));
const obstacle={id:'block',x:130,y:96,radius:28,fixed:true},obstacles=[obstacle,...far],courses=[];
timings.blockedNavigation=sample(90,()=>courses.push(seaCourse({...emptyShip},{x:300,y:96},obstacles,{width:768,height:192})));outcomes.courses=hash(courses);
const world=new ShipWarsMatch({bots:false}),ship=world.ships[0];Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:6,turnRate:0});
const ice=terrainBody({id:'ice',kind:'iceberg',model:'iceberg-1',x:100,y:103,z:0,heading:0,scale:1}),other=terrainBody({...ice,id:'other',x:102,y:106}),rock=terrainBody({id:'rock',kind:'rock',model:'rock-1',x:104,y:110,z:0,heading:0,scale:1}),terrain=[...far,ice,other,rock],contacts=[];
for(let n=0;n<60;n++){advanceTerrain(terrain,1/30,{width:20000,height:20000});resolveTerrain([ship],terrain,(s,o,hit)=>contacts.push([o.id,hit]));}
outcomes.contacts=hash({ship,ice,other,rock,contacts});
const near=['rock-1','rock-2','rock-3','coral-1','coral-2','coral-3'].map((model,i)=>({id:model,model,x:100+i*80,y:100,z:0,heading:i*.41,scale:2}));
const map={islands:[...far.map(o=>({...o,model:'rock-1',heading:0,scale:1})),...near,{...near[0],id:'tie'}]},hits=[];
timings.projectileSweeps=sample(300,n=>{
 const o=near[n%near.length],p=shoalModels[o.model].scene.parts[0],c=Math.cos(o.heading),s=Math.sin(o.heading),center={x:o.x+(p.x*c-p.y*s)/16,y:o.y+(p.x*s+p.y*c)/16,z:p.z/16+(n%5===0?100:0)},r=n%7===0?1000:10;
 const hit=harpoonTerrainHit(map,{...center,x:center.x-r},{...center,x:center.x+r});hits.push(hit?[hit.terrain.id,hit.entry]:null);
});assert.ok(hits.some(Boolean));outcomes.projectiles=hash(hits);
const store=new BountyStore();
try{
 const fixture=resolve('build/act6-boss/player-boat-fixture.json'),profile=existsSync(fixture)?JSON.parse(readFileSync(fixture,'utf8')):undefined;
 const w=new BountyCampaign({store,index:5,difficulty:'story',seed:20,profile});w.campaignPhase='combat';w.combatStarted=0;
 const stateFile=resolve(process.env.TERRAIN_STATE??'build/act6-boss/verified-fight/fight-2.json');let captured=false;
 if(existsSync(stateFile)){
  const state=hydrateSnapshot(JSON.parse(readFileSync(stateFile,'utf8')));
  if(state.ships.every(s=>s.hp>0)){
   captured=true;w.time=state.time;
   for(const s of w.ships){const source=state.ships.find(v=>v.team===s.team),components=new Map(source.components.map(c=>[c.id,c]));
    for(const c of s.components)if(components.has(c.id))Object.assign(c,components.get(c.id));
    for(const key of ['x','y','heading','vx','vy','turnRate','hp','maxHp','deckHoles','deckRevision','damageRevision','repairRevision'])if(source[key]!==undefined)s[key]=structuredClone(source[key]);
   }
   for(const body of w.terrain){const pose=state.icebergs?.find(o=>o.id===body.id);if(pose)Object.assign(body,pose);}
  }
 }
 const ticks=[],history=[];
 for(let n=0;n<180;n++){const at=performance.now();w.step(1/30);if(n%2===0)w.snapshot({immutableMetadata:true});if(n>=30)ticks.push(performance.now()-at);history.push({time:w.time,ships:w.ships.map(s=>({x:s.x,y:s.y,heading:s.heading,hp:s.hp,holes:s.deckHoles,components:s.components.map(c=>[c.id,c.hp,c.destroyed])})),ice:w.terrain.filter(o=>!o.fixed).map(o=>[o.id,o.x,o.y,o.vx,o.vy])});}
 timings.act6Combined=stats(ticks);outcomes.act6=hash(history);
 console.log(JSON.stringify({timings,outcomes,terrain:w.terrain.length,capturedFight:captured}));
}finally{store.close();}
