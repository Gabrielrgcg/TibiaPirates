import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {Session} from 'node:inspector/promises';

// Loading old source at its real module URL retains current unchanged assets and relative imports.
const reference=process.env.PROJECTILE_REFERENCE_DIR;
if(reference){
 const {registerHooks}=await import('node:module');assert.equal(typeof registerHooks,'function','Reference control requires Node with registerHooks (the measured host uses Node 24).');
 const root=resolve('mods/tibia-pirates'),files=new Set(['fishing/src/linked-kraken.mjs','naval/src/ballistics.mjs','naval/src/mythic-renderer.mjs']);registerHooks({load(url,context,next){
  if(url.startsWith('file:')){const path=fileURLToPath(url);if(path.startsWith(root+sep)&&files.has(relative(root,path).split(sep).join('/'))){const old=resolve(reference,'mods/tibia-pirates',relative(root,path));assert.ok(existsSync(old),'Missing reference module '+old);return {format:'module',source:readFileSync(old,'utf8'),shortCircuit:true};}}
  return next(url,context);
 }});
}
const {BountyCampaign}=await import('../src/bounty-campaign.mjs'),{BountyStore}=await import('../src/bounty-store.mjs');
const {configureStress}=await import('./mod-audit-fixtures.mjs'),{distribution}=await import('./performance-audit.mjs');
const output=resolve(process.argv[2]??'build/test-results/projectile-world');await mkdir(output,{recursive:true});
const store=new BountyStore(),world=new BountyCampaign({store,index:2,seed:42});
const ticks=Number(process.env.PROJECTILE_TICKS??60);assert.ok(Number.isInteger(ticks)&&ticks>=10&&ticks<=180);
try{
 world.id='projectile-control';world.phase='live';world.campaignPhase='combat';world.botMayCallNature=()=>false;
 const maintain=configureStress(world,'battle-stress','arcade');maintain(0);
 const owner=world.crew.find(a=>a.team==='coral');world.natureCall.random=()=>.7;
 assert.ok(world.natureCall.cast(owner),'controlled Kraken cast');
 const creature=world.creatures.find(c=>c.summon?.form==='kraken');Object.assign(creature.summon,{expiresAt:world.time+10000,activeAt:world.time,phaseAt:world.time,phase:'active'});
 Object.assign(creature,{x:world.ships[0].x+8,y:world.ships[0].y+5,z:-.5});
 // Private damage suppression retains all eight collision/grab chains throughout the comparison.
 world.krakens.hit=()=>true;
 const contacts=createHash('sha256'),original=world.krakens.projectileHit;let contactCount=0;
 world.krakens.projectileHit=function(...args){const hit=original.apply(this,args);if(hit){contactCount++;contacts.update(hit.arm.id+':'+hit.t.toPrecision(14)+';');}return hit;};
 const times=[],counts=[];let profile;const session=process.env.PROJECTILE_PROFILE==='1'?new Session():null;
 if(session){session.connect();await session.post('Profiler.enable');await session.post('Profiler.start');}
 const started=performance.now();
 for(let i=0;i<ticks+6;i++){
  maintain(0);const begin=performance.now();world.step(1/30);const elapsed=performance.now()-begin;maintain(0);
  const active=world.krakens.exposedArms().filter(a=>a.creatureId===creature.id);assert.equal(active.length,8,'all eight arms must remain alive and exposed');
  assert.equal(world.campaignPhase,'combat');assert.equal(creature.summon.phase,'active');
  if(i>=6){times.push(elapsed);counts.push(active.length);}
 }
 const elapsedMs=performance.now()-started;
 if(session){profile=(await session.post('Profiler.stop')).profile;session.disconnect();await writeFile(resolve(output,'server.cpuprofile'),JSON.stringify(profile));}
 assert.ok(contactCount>0,'The held enemy Kraken must receive real projectile contacts.');
 const report={variant:reference?'before':'after',node:process.version,ticks,dt:1/30,tickMs:distribution(times),elapsedMs,armsMin:Math.min(...counts),armsMax:Math.max(...counts),contactCount,contactHash:contacts.digest('hex'),ships:world.ships.length,crew:world.crew.length,terrain:world.terrain.length,shots:world.projectiles.length,effects:world.effects.length,note:'Unpaced whole authoritative simulation ticks on a private fixed-seed Arcade map. All eight functional arms and 120 projectiles are held present. This is a controlled CPU comparison, not display FPS or a live clock ratio.'};
 await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{store.close();}
