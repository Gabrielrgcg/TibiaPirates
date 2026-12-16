import test from 'node:test';
import assert from 'node:assert/strict';
import {OceanProfile,depthSource} from '../src/ocean-depth.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';

test('broad shelf descends to floor 15, while stacked rooms lift a rounded shelf',()=>{
 const rows=[[1,2,60,0,1,0],[26,25,7,1,10,-6000],[26,25,7,1,11,-9000]];
 const p=new OceanProfile(64,64,Int16Array.from(rows.flat()));
 assert.equal(p.height(60,60),landFloorHeight(15));
 assert(p.height(25,5)>-3&&p.height(25,19)<-4);
 assert(p.height(30,25)>-6);
 assert(p.height(31,26)>-6);
 assert(p.height(34,25)>p.height(37,25));
 assert(p.height(37,25)>p.height(44,25));
 p.update({entries:{'tile:10':[0,0,-1]}});
 assert(p.height(30,25)<-6&&p.height(30,25)>-7);
});

test('only ship fittings are excluded from underground room constraints',()=>{
 assert.equal(depthSource([0,0,8,25,0,4608],false),null);
 assert.equal(depthSource([0,0,8,22,0,405,0,0,0,0],true),null);
 assert(depthSource([0,0,8,22,0,405,0,0,0,0],false));
 assert(depthSource([0,0,14,22,0,354,0,0,0,0],true));
});

test('a native bank crossing a roof keeps the sand cover in the water mesh and collision',async()=>{
 const {PackedBanks}=await import('../src/packed-banks.mjs');
 const {oceanFloorRuns}=await import('../src/ocean-floor.mjs');
 const {mappedWaterGeometry}=await import('../../fishing/src/cave-seabed.mjs');
 const banks=new PackedBanks([[10,10,7,4608,1]],'0:0',0);
 const sector={banks,waters:[],surfaces:[],solids:[],refs:[]};
 const profile=new OceanProfile(32,32,Int16Array.from([10,10,1,1,101,200]),undefined,.775);
 const runs=oceanFloorRuns(sector,0,0,.625,[],[sector],true,profile);
 assert(runs.raisedBanks?.size>0);
 const water=mappedWaterGeometry(sector,0,0,runs.rows,runs.coverage,runs.raisedBanks);
 try{
  const p=water.attributes.position;
  for(let i=0;i<p.count;i++)if(p.getX(i)>=10&&p.getX(i)<=11&&-p.getZ(i)>=10&&-p.getZ(i)<=11)assert(p.getY(i)>=.27499);
  assert(runs.rows.filter(r=>r.triangle&&r[0]>=10&&r[0]+r[2]<=11&&r[1]>=10&&r[1]+r[3]<=11).every(r=>r[4]>=.27499));
 }finally{water.dispose();}
});

test('opposing banks leave a deeper channel and uncached sectors share their slope after a roof edit',async()=>{
 const {oceanFloorRuns,EMPTY_SEA}=await import('../src/ocean-floor.mjs');
 const {surfaceHeight,surfaceContains}=await import('../src/land-surfaces.mjs');
 const rows=Int16Array.from([28,8,10,0,1,0,28,16,10,0,1,0,30,25,4,1,81,-2000]);
 const p=new OceanProfile(64,40,rows);
 assert(p.height(32,12)<p.height(32,10)-1);
 const sample=(x,v)=>{const r=oceanFloorRuns(EMPTY_SEA,x,0,.625,[],[],true,p).rows.find(r=>surfaceContains(r,32,v));return surfaceHeight(r,32,v);};
 for(const dz of [0,-.7]){
  p.update({entries:{'tile:81':[0,0,dz]}});
  for(const v of [23.125,24.625,25.5,26.25])assert(Math.abs(sample(32,v)-sample(0,v))<1e-8);
  assert(Math.abs(sample(32,25.5)-(-2+dz+.12))<1e-8);
 }
});

test('raised cave roofs leave half a metre of still water, including after placement edits',()=>{
 const sea=.775;
 const p=new OceanProfile(32,32,Int16Array.from([10,10,3,1,101,1100,12,11,1,2,102,1500]),undefined,sea);
 for(const entries of [{},{'wall:102':[0,0,3]}]){
  p.update({entries});
  assert.equal(p.highest,.275);
  assert.equal(p.at(12.4,11.3),.275);
  assert(Math.max(...p.heights)<=275);
  assert.equal(p.height(30,30),landFloorHeight(15));
 }
});

test('a lifted bank has only one exterior walking surface',async()=>{
 const {LandGeometry,LandWorld}=await import('../src/land-world.mjs');
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]},
  {depthRuns:Int16Array.from([10,10,1,1,101,1100]),oceanRise:.775});
 g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[10,10,7,4608,257]],waters:[[10,10,1,1,0,7]]});
 const land=new LandWorld(g,{walkShoreBanks:true});
 const bank=g.get('0:0').banks;
 let probes=0;
 for(let i=0;i<bank.length;i++){
  const t=bank.data.subarray(i*15+6,i*15+15);
  const x=(t[0]+t[3]+t[6])/3,y=(t[1]+t[4]+t[7])/3,z=(t[2]+t[5]+t[8])/3;
  if(z>=.25)continue;
  assert.equal(land.support({x,y,z,floor:7},{rise:.001,drop:.001}),null,'old bank height must not support feet beneath the sand');
  probes++;
 }
 assert(probes>0);
});
