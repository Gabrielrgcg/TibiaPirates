import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {LandGeometry,LandWorld,LAND_BODY} from '../src/land-world.mjs';

function fixture(corner=false){
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p');
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[[0,0,32,32,1.205,0,0,0,0,7]],solids:[[16,0,.2,32,1.205,15,0,'wall'],...(corner?[[0,16,32,.2,1.205,15,0,'corner']]:[])],doors:[]});
 w.land=new LandWorld(g);a.flight={x:16-LAND_BODY.radius-LAND_BODY.skin,y:corner?16-LAND_BODY.radius-LAND_BODY.skin:14,z:7,vx:0,vy:0,vz:-2,baseVx:0,baseVy:0};
 return {w,a};
}
for(const dt of [1/60,1/30,.1])for(const corner of [false,true]){
 test(`holding into ${corner?'a corner':'a wall'} preserves free fall at dt=${dt}`,()=>{
  const {w,a}=fixture(corner),{w:free,a:other}=fixture(false);
  other.flight.x=12;other.flight.y=12;
  for(let i=0;i<Math.ceil(.65/dt);i++){
   w.time+=dt;free.time+=dt;w.heroRuntime.fly(a,{moveX:1,moveY:corner?1:0},dt);free.heroRuntime.fly(other,{},dt);
   assert.ok(a.flight);assert.ok(other.flight);
   assert.ok(Math.abs(a.flight.z-other.flight.z)<1e-7,`wall fall ${a.flight.z}, free fall ${other.flight.z}`);
   assert.equal(a.flight.vz,other.flight.vz);assert.ok(a.flight.x<=16-LAND_BODY.radius);
  }
  for(let i=0;i<120&&a.flight;i++){w.time+=dt;w.heroRuntime.fly(a,{moveX:1,moveY:corner?1:0},dt);}
  assert.equal(a.flight,null);assert.ok(a.terrainSupport);assert.ok(Math.abs(a.worldPosition.z-1.205)<1e-6);
 });
}
