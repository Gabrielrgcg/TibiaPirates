import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {ShipWarsMatch} from '../../naval/src/simulation.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {testWorld} from '../test/helpers/world.mjs';

const directory=resolve(process.argv[2]??'build/collision-review/performance');await mkdir(directory,{recursive:true});
const stats=values=>{values.sort((a,b)=>a-b);return {p50:values[Math.floor(values.length*.5)],p99:values[Math.floor(values.length*.99)]};},report=[];
{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p'),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[[0,0,32,32,1.205,0,0,0,0,7]],solids:[[16,0,.2,32,1.205,15,0,'wall']],doors:[]});w.land=new LandWorld(g);
 let queries=0;const query=g.query.bind(g);g.query=(...args)=>{queries++;return query(...args);};const timings=[];
 for(let i=0;i<3300;i++){a.flight={x:15.7999,y:14,z:7,vx:0,vy:0,vz:-2,baseVx:0,baseVy:0};const at=performance.now();w.heroRuntime.fly(a,{moveX:1},1/30);if(i>=300)timings.push(performance.now()-at);}
 report.push({scenario:'wall-flight',ticks:3000,simulationMs:stats(timings),queriesPerTick:queries/3300,rssMiB:process.memoryUsage().rss/1048576});
}
for(const scenario of ['distributed','crowded']){
 const f=testWorld(),{world,store,a}=f;
 try{
  const origin=world.point(a);world.content.npcs=[];world.nextThink=world.nextSave=Infinity;
  for(let i=1;i<25;i++){const c=store.createCharacter('bench-'+i,{name:'Contact '+String.fromCharCode(65+i)+'on',sex:'male'});world.join('bench-'+i,c.id);}
  world.crew.forEach((a,i)=>world.place(a,{x:origin.x+(i%5)*(scenario==='crowded'?.42:3),y:origin.y+Math.floor(i/5)*(scenario==='crowded'?.42:3),z:origin.z}));
  for(let i=0;i<512;i++)world.monsters.set('body-'+i,{id:'body-'+i,x:origin.x+20+(i%32)*2,y:origin.y+Math.floor(i/32)*2,z:origin.z,hp:100,type:'fixture',spawn:{floor:7}});
  const timings=[],checks=[],pushes=[];
  for(let tick=0;tick<450;tick++){
   for(const [i,a]of world.crew.entries())world.input(a.id,scenario==='crowded'?{moveX:i%5<2?1:-1,moveY:Math.floor(i/5)<2?1:-1}:{moveX:Math.sin(tick/60)*.15,moveY:Math.cos(tick/60)*.15},tick+1);
   const at=performance.now();world.step(1/30);if(tick>=150){timings.push(performance.now()-at);checks.push(world.bodies.index.checks);pushes.push(world.bodies.mover.pushes);}
  }
  assert.ok(Math.max(...pushes)<=128);assert.ok(world.crew.every(a=>!a.dead&&!a.water));
  report.push({scenario,players:25,monsters:512,ticks:300,simulationMs:stats(timings),bodyChecks:stats(checks),maxPushes:Math.max(...pushes),rssMiB:process.memoryUsage().rss/1048576,ai:false,snapshotEncoding:false});
 }finally{f.close();}
}
await writeFile(resolve(directory,'collisions.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
