import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';

const root=resolve('mods/tibia-pirates'),reference=process.env.SHIP_UPDATE_REFERENCE;
if(reference)assert.ok(existsSync(resolve(reference,'mods/tibia-pirates/naval/src/naval-core.mjs')),'Capture the baseline source before benchmarking.');
// The unsupported width exists only in this private measurement process.
registerHooks({load(url,context,next){
 if(url.startsWith('file:')){const path=fileURLToPath(url);if(path.startsWith(root+sep)&&path.endsWith('.mjs')){
  const old=reference&&resolve(reference,'mods/tibia-pirates',relative(root,path));let source=old&&existsSync(old)?readFileSync(old,'utf8'):null;
  if(path.endsWith(sep+'ship-construction.mjs'))source=(source??readFileSync(path,'utf8')).replace('width>SHIP_LIMITS.width','width>13');
  if(source!==null)return {format:'module',source,shortCircuit:true};
 }}return next(url,context);
}});
const {ShipWarsMatch}=await import('../src/simulation.mjs'),{constructionHull}=await import('../src/ship-construction.mjs');
const {defaultLayout}=await import('../src/ship-classes.mjs'),{SnapshotEncoder,prepareSnapshot}=await import('../src/snapshot-codec.mjs');
const {percentiles}=await import('./performance-scenarios.mjs');
const {hullGeometry}=await import('../src/ship-collision.mjs');
const output=resolve(process.argv[2]??'build/ship-updates/cpu');await mkdir(output,{recursive:true});
const report={variant:reference?'before':'after',node:process.version,seed:42,warmup:60,samples:300,reports:[]};
const only=process.env.SHIP_UPDATE_CASES?.split(','),tickOnly=process.env.SHIP_UPDATE_TICK_ONLY==='1';
const stats=values=>values.length?percentiles(values):undefined;
const cases=[[7,5,'open'],[15,9,'two-deck'],[29,11,'two-deck'],[25,13,'two-deck']].flatMap(row=>[1,3].map(count=>[...row,count,'separated']));
cases.push(...['contact','rotation','combat120'].map(s=>[29,11,'two-deck',3,s]));
for(const [length,width,mode,count,scenario]of cases){
 const id=`${length}x${width}-${count}${scenario==='separated'?'':'-'+scenario}`;if(only&&!only.includes(id))continue;
 const layout={...defaultLayout(),version:2,classId:'custom',...constructionHull(length,width,mode)},teams=Array.from({length:count},(_,i)=>['azure','coral','third'][i]);
 const world=new ShipWarsMatch({seed:42,bots:false,crewSize:5,teams,shipLoadouts:Object.fromEntries(teams.map(t=>[t,{layout}]))});
 for(const [i,s]of world.ships.entries())Object.assign(s,{x:100+i*60,y:100,throttle:0});
 let collisionPasses=0,projectilePasses=0,serial=0;for(const method of ['resolveShipCollision','stepWeaponProjectiles']){const original=world[method];world[method]=function(...args){if(method==='resolveShipCollision')collisionPasses++;else projectilePasses++;return original.apply(this,args);};}
 if(scenario==='combat120')for(const ship of world.ships){ship.hp=ship.maxHp=1e8;for(const c of ship.components)c.hp=c.maxHp=1e8;ship.damageRevision++;}if(scenario==='combat120')for(const c of world.crew)c.hp=c.maxHp=1e8;
 const points=hullGeometry(world.ships[0]).polygons.flat(),gap=Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y))-.03;
 const maintain=()=>{if(scenario==='contact')for(const [i,ship]of world.ships.entries())Object.assign(ship,{x:100,y:100+i*gap,heading:0,vx:0,vy:i?-2:2,turnRate:0,hp:ship.maxHp});if(scenario==='rotation')for(const ship of world.ships)ship.turnRate=.2;while(scenario==='combat120'&&world.projectiles.length<120)world.projectiles.push({id:'stress-'+serial++,kind:'cannon',shotType:'explosive',team:'coral',weaponId:'port-0',x:80,y:100+(serial%9-4)*1.2,z:1.5,vx:30,vy:0,vz:1,age:0,ttl:8,damage:90});};
 const ticks=[],build=[],prepare=[],encode=[],encoders=Array.from({length:15},()=>new SnapshotEncoder()),outcomes=createHash('sha256');let keyframeBytes,wireBytes=0;
 globalThis.gc?.();const heapStart=process.memoryUsage().heapUsed;
 for(let i=0;i<360;i++){
  maintain();const start=performance.now();world.step(1/30);const t=performance.now();if(tickOnly){if(i>=60){ticks.push(t-start);outcomes.update(JSON.stringify([world.time,world.ships.map(s=>[s.x,s.y,s.heading,s.hp]),world.score]));}continue;}
  const state=world.snapshot({immutableMetadata:true}),s=performance.now(),prepared=prepareSnapshot(state),p=performance.now();
  const packet=encoders[0].encode(prepared);const e=performance.now();
  if(i===60)keyframeBytes=Buffer.byteLength(new SnapshotEncoder().encode(prepared).data);
  if(i>=60){ticks.push(t-start);build.push(s-t);prepare.push(p-s);encode.push(e-p);wireBytes+=Buffer.byteLength(packet.data);outcomes.update(JSON.stringify([state.time,state.ships.map(s=>[s.x,s.y,s.heading,s.hp]),state.score,world.projectiles.map(p=>[p.id,p.x,p.y,p.z])]));}
 }
 const fanout={};for(const recipients of tickOnly?[]:[1,15]){const times=[];for(let i=0;i<60;i++){world.time+=1/30;const state=world.snapshot({immutableMetadata:true}),start=performance.now(),prepared=prepareSnapshot(state);for(let j=0;j<recipients;j++)encoders[j].encode(prepared);times.push(performance.now()-start);}fanout[recipients]=percentiles(times);}
 globalThis.gc?.();report.reports.push({id,length,width,mode,scenario,collisionPasses,projectilePasses,ships:count,stressOnly:width>11,structures:layout.structures.length,tickOnly,tickMs:stats(ticks),snapshotMs:stats(build),preparationMs:stats(prepare),encodingMs:stats(encode),fanoutMs:fanout,keyframeBytes,payloadBytesPerSecondAt30Hz:wireBytes/10,heapDeltaBytes:process.memoryUsage().heapUsed-heapStart,rssMiB:process.memoryUsage().rss/1024**2,outcomeHash:outcomes.digest('hex')});
 console.log(JSON.stringify(report.reports.at(-1)));
}
report.note='Unpaced private fixed-seed measurements. Stress width is enabled only by this process loader; production limits stay 29x11. Payload rate excludes SSE/HTTP framing and is 30Hz arithmetic, not live transport capacity.';
await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));
