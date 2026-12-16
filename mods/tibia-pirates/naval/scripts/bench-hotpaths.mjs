import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createLinkedArms,linkedArmPoints,linkedProjectileHit} from '../../fishing/src/linked-kraken.mjs';
import {tentacleRadius} from '../../fishing/src/tentacle-animation.mjs';
import {RIG_REACH} from '../../fishing/src/chain-solver.mjs';
import {nativeOuterOutline} from '../src/native-outline.mjs';
import {prepareRecipePick,pickPreparedRecipe} from '../src/aim-picking.mjs';
import {SnapshotEncoder,SnapshotDecoder,prepareSnapshot} from '../src/snapshot-codec.mjs';
import {commonSnapshot} from './mod-audit-fixtures.mjs';
import {distribution} from './performance-audit.mjs';

const reference=process.env.RENDER_REFERENCE_DIR;assert.ok(reference,'Set RENDER_REFERENCE_DIR to the pre-change repository-shaped source snapshot.');
const output=resolve(process.argv[2]??'build/test-results/hotpaths');await mkdir(output,{recursive:true});
const load=name=>import(pathToFileURL(resolve(reference,'mods/tibia-pirates/naval/src',name+'.mjs')).href);
const oldSweep=(await load('ballistics')).sweepCapsule3D,oldOutline=(await load('native-outline')).nativeOuterOutline,oldPick=(await load('aim-picking')).pickRecipe,OldEncoder=(await load('snapshot-codec')).SnapshotEncoder;
const results=[];
function measure(name,before,after,repeat=7){
 before();after();const samples={before:[],after:[]};
 for(let i=0;i<repeat;i++)for(const variant of i%2?['after','before']:['before','after']){const start=performance.now();(variant==='before'?before:after)();samples[variant].push(performance.now()-start);}
 const row={name,beforeMs:distribution(samples.before),afterMs:distribution(samples.after)};row.speedup=row.beforeMs.p50/row.afterMs.p50;results.push(row);console.log(JSON.stringify(row));
}
const e={id:'bench',x:4,y:6,z:-.5,heading:.31};e.arms=createLinkedArms(e,0);
function uncachedHit(arm,a,b,time){
 const root=arm.rigged?{x:e.x+Math.cos(e.heading)*(Math.cos(arm.index*Math.PI/4)*2.6)-Math.sin(e.heading)*(Math.sin(arm.index*Math.PI/4)*2.6),y:e.y+Math.sin(e.heading)*(Math.cos(arm.index*Math.PI/4)*2.6)+Math.cos(e.heading)*(Math.sin(arm.index*Math.PI/4)*2.6),z:e.z+.9}:arm;
 if(Math.min(Math.hypot(a.x-root.x,a.y-root.y,a.z-root.z),Math.hypot(b.x-root.x,b.y-root.y,b.z-root.z))>arm.reach+6+Math.hypot(b.x-a.x,b.y-a.y))return Infinity;
 const points=linkedArmPoints(e,arm,Math.floor(time*12)/12);let first=Infinity;
 for(let i=1;i<points.length;i++){const t=oldSweep(a,b,points[i-1],points[i],Math.max(.2,tentacleRadius((i-1)/28)*arm.reach/RIG_REACH));if(t!==null)first=Math.min(first,t);}return first;
}
const queries=[];for(const arm of e.arms){const points=linkedArmPoints(e,arm,1);for(let i=0;i<120;i++){const p=points[i%points.length],offset=i%3===0?6:0;queries.push({arm,a:{x:p.x-2,y:p.y+offset,z:p.z},b:{x:p.x+2,y:p.y+offset,z:p.z}});}}
let maxHitError=0;for(const {arm,a,b}of queries){const x=uncachedHit(arm,a,b,1),y=linkedProjectileHit(e,arm,a,b,1);assert.equal(Number.isFinite(x),Number.isFinite(y));if(Number.isFinite(x)){maxHitError=Math.max(maxHitError,Math.abs(x-y));assert.ok(Math.abs(x-y)<1e-11);}}
let checksum=0;measure('960 projectile/arm queries at one exact pose',()=>{e.x+=.000001;for(const q of queries)checksum+=Number.isFinite(uncachedHit(q.arm,q.a,q.b,1));},()=>{e.x+=.000001;for(const q of queries)checksum+=Number.isFinite(linkedProjectileHit(e,q.arm,q.a,q.b,1));},5);
const pixels=new Uint8Array(192*192*4);for(let y=75;y<110;y++)for(let x=78;x<106;x++)if(x<84||x>99||y<82||y>103)pixels.set([95,70,40,255],(y*192+x)*4);
const scratchA={},scratchB={};assert.deepEqual(nativeOuterOutline(pixels,192,192,scratchB),oldOutline(pixels,192,192,scratchA));
measure('15 sparse native 192px outlines',()=>{for(let i=0;i<15;i++)oldOutline(pixels,192,192,scratchA);},()=>{for(let i=0;i<15;i++)nativeOuterOutline(pixels,192,192,scratchB);});
const model={options:{scale:32,rx:15,ry:20,rz:5}},parts=Array.from({length:80},(_,i)=>({x:i%10-5,y:Math.floor(i/10)-4,z:0,sx:1,sy:1,sz:2,rx:i%30,ry:i%10,rz:i%20}));
const ship={x:0,y:0,heading:.8,heave:.1},piece={x:0,y:0,z:2},prepared=prepareRecipePick(ship,piece,model,parts,.8),rays=Array.from({length:100},(_,i)=>({origin:{x:i%10-5,y:Math.floor(i/10)-5,z:20},direction:{x:0,y:0,z:-1}}));
for(const ray of rays){const a=oldPick(ray,ship,piece,model,parts,.8),b=pickPreparedRecipe(ray,prepared);assert.equal(a,b);}
measure('100 rays through 80 prepared recipe solids',()=>{for(const ray of rays)oldPick(ray,ship,piece,model,parts,.8);},()=>{for(const ray of rays)pickPreparedRecipe(ray,prepared);});
const state=commonSnapshot(),beforeEncoders=Array.from({length:5},()=>new OldEncoder()),afterEncoders=Array.from({length:5},()=>new SnapshotEncoder());let stamp=0;
const values=Array.from({length:5},(_,i)=>({state,room:{captain:i===0},career:{identity:String(i),coins:i}}));
const before=()=>{state.time=stamp++;for(let frame=0;frame<10;frame++){state.time+=.03;for(let i=0;i<5;i++)beforeEncoders[i].encode(values[i]);}};
const after=()=>{state.time=stamp++;for(let frame=0;frame<10;frame++){state.time+=.03;const common=prepareSnapshot(state);for(let i=0;i<5;i++)afterEncoders[i].encode(prepareSnapshot(values[i],{state:common}));}};
measure('10 broadcasts to five isolated Fishing recipients',before,after,5);
for(const Encoder of [OldEncoder,SnapshotEncoder])for(const value of values){const encoder=new Encoder(),decoder=new SnapshotDecoder(),packet=encoder.encode(value);assert.deepEqual(decoder.receive(packet.event,JSON.parse(packet.data)),JSON.parse(JSON.stringify(value)));}
const report={node:process.version,reference,queries:queries.length,maxHitError,checksum,results,note:'Alternating isolated CPU controls, not client FPS or whole-server capacity. The uncached arm reference retains the pre-change chain/sweep algorithm; linkedArmPoints itself is unchanged.'};
await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));
