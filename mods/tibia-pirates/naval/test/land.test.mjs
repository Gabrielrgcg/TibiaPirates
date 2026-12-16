import test from 'node:test';
import assert from 'node:assert/strict';
import {LandClient} from '../src/land-client.mjs';
import {LandGeometry,LandWorld,LAND_BODY} from '../src/land-world.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {LocalWalker} from '../src/client-motion.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {shipObjects} from '../src/naval-core.mjs';
import {cameraBodyOpacity} from '../src/camera.mjs';

export function landFixture({surfaces=[[0,0,32,32,1.205,0,0,0,0,7]],solids=[],doors=[]}={}){
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[[0,0,0,1],[1,0,1,1]]});
 geometry.install('0:0',{surfaces,solids,doors});return new LandWorld(geometry);
}
test('expensive route searches yield to the simulation clock and resume in round-robin order',()=>{
 const land=landFixture(),visited=[];let clock=0;
 for(const owner of ['rat','player'])land.routeJobs.set(owner,{revision:land.navigationRevision,iterator:(function*(){
  for(let n=0;n<6;n++){clock+=3;visited.push(owner);yield;}
  return [];
 })()});
 assert.equal(land.advanceRoutes(12,4,()=>clock),2);
 assert.deepEqual(visited,['rat','player']);
 while(land.routeJobs.size)land.advanceRoutes(12,4,()=>clock);
 assert.equal(visited.length,12);
});
test('one route expansion shares nearby collision rows across its four walking probes',()=>{
 const land=landFixture(),query=land.geometry.query.bind(land.geometry);let reads=0;
 land.geometry.query=(...bounds)=>{reads++;return query(...bounds);};
 const search=land.localRouteSteps({x:3,y:3,z:1.205},{x:6,y:3,z:1.205},32);
 search.next();reads=0;search.next();assert.ok(reads<=2,'collision reads in one unobstructed expansion: '+reads);
 let step;do{step=search.next();}while(!step.done);assert.equal(step.value.at(-1).x,6);
});
test('land movement updates facing, locomotion and acknowledgements',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p',{team:'azure'});
 w.land=landFixture();a.terrainSupport='0:0/0';a.worldPosition={x:3,y:3,z:1.205};a.facing=Math.PI;
 w.input('p',{moveX:1,run:true},3);w.crewStep(a,w.ships[0],.1);
 assert.equal(a.facing,0);assert.equal(a.moving,true);assert.equal(a.running,true);assert.equal(a.acknowledgedInput.sequence,3);
 assert.ok(Math.abs(a.worldPosition.x-3.42)<1e-6);
 w.input('p',{},4);w.crewStep(a,w.ships[0],.1);assert.equal(a.moving,false);assert.equal(a.running,false);assert.equal(a.facing,0);
});
test('land prediction advances world position without moving the authority',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p',{team:'azure'});a.terrainSupport='0:0/0';a.worldPosition={x:3,y:3,z:1.205};
 const walker=new LocalWalker();walker.land=landFixture();walker.update(w.snapshot(),a.id,1000);walker.setInput({moveX:1,run:true},1000);
 const predicted=walker.sample(1100);assert.ok(predicted.worldPosition.x>3.35);assert.equal(a.worldPosition.x,3);assert.equal(predicted.facing,0);
});

test('same-frame render sampling preserves predicted land walk and run animation state',()=>{
 for(const run of [false,true]){
  const world=new ShipWarsMatch({bots:false}),actor=world.join('p');actor.terrainSupport='0:0/0';actor.worldPosition={x:3,y:3,z:1.205};
  const walker=new LocalWalker();walker.land=landFixture();walker.update(world.snapshot(),actor.id,1000);walker.setInput({moveX:1,run},1000);
  walker.setInput({moveX:1,run},1100);const point={...walker.actor.worldPosition},speed=walker.actor.moveSpeed;
  for(const time of [1100,1099,1100]){const rendered=walker.sample(time);assert.deepEqual(rendered.worldPosition,point);assert.equal(rendered.moving,true);assert.equal(rendered.running,run);assert.equal(rendered.moveSpeed,speed);}
  walker.setInput({},1100);assert.equal(walker.sample(1116).moving,false);
 }
});

test('a blocked or stale predicted land walker stops despite repeated same-frame samples',()=>{
 const world=new ShipWarsMatch({bots:false}),actor=world.join('p');actor.terrainSupport='0:0/0';actor.worldPosition={x:4.79,y:3,z:1.205};
 const walker=new LocalWalker();walker.land=landFixture({solids:[[5,0,.05,15,1.205,5,0,'wall']]});walker.update(world.snapshot(),actor.id,1000);walker.setInput({moveX:1,run:true},1000);
 walker.setInput({moveX:1,run:true},1100);walker.sample(1100);walker.setInput({moveX:1,run:true},1200);
 const blocked=walker.sample(1200);assert.equal(blocked.moving,false);assert.equal(blocked.running,false);assert.ok(blocked.worldPosition.x<4.801);
 walker.actor.worldPosition={x:3,y:3,z:1.205};walker.setInput({moveX:1,run:true},1250);assert.equal(walker.sample(1250).moving,true);
 const stale=walker.sample(1700);assert.equal(stale.moving,false);assert.equal(stale.running,false);assert.equal(walker.sample(1700).moving,false);
});
test('diagonals are normalized and idle keeps facing',()=>{
 const land=landFixture(),a=land.move({x:2,y:2,z:1.205},{x:1,y:1},1,2.65);
 assert.ok(Math.abs(Math.hypot(a.point.x-2,a.point.y-2)-2.65)<1e-5);
});
test('swept walls stop running and allow sliding without tunnelling',()=>{
 const land=landFixture({solids:[[5,0,.05,15,1.205,5,0,'wall']]}),r=land.move({x:4,y:3,z:1.205},{x:1,y:1},1,4.2);
 assert.ok(r.point.x<=5-LAND_BODY.radius+.001);assert.ok(r.point.y>5);
 const blocked=land.move({x:5-LAND_BODY.radius-.0001,y:3,z:1.205},{x:1,y:0},.1,4.2);assert.equal(blocked.moving,false);
});
test('surface height agrees with flat floors, bridge floors and roof triangles',()=>{
 const land=landFixture({surfaces:[[0,0,10,10,1.205,0,0,0,0,7],[2,2,4,4,4.705,0,0,0,0,5],[12,0,4,4,1.205,0,.8,.8,0,7]]});
 assert.equal(land.support({x:3,y:3,z:1.205}).z,1.205);assert.equal(land.support({x:3,y:3,z:4.705}).z,4.705);
 assert.ok(Math.abs(land.support({x:14,y:2,z:1.605}).z-1.605)<1e-6);
});
test('stairs climb and descend continuously while a high step is blocked',()=>{
 const land=landFixture({surfaces:[[0,0,4,4,1.205,0,0,0,0,7],[4,0,2,4,1.205,0,1.75,1.75,0,7],[6,0,8,4,2.955,0,0,0,0,6]]});
 const up=land.move({x:3,y:2,z:1.205},{x:1,y:0},1,4.2);assert.ok(up.point.x>7);assert.ok(Math.abs(up.point.z-2.955)<1e-6);
 const down=land.move(up.point,{x:-1,y:0},1,4.2);assert.ok(Math.abs(down.point.z-1.205)<1e-6);
});
test('flight lands on first floor and upward heads collide with ceilings',()=>{
 const land=landFixture({surfaces:[[0,0,32,32,1.205,0,0,0,0,7],[2,2,4,4,3,0,0,0,0,6]]});
 const down=land.sweep({x:3,y:3,z:5},{x:3,y:3,z:0});assert.equal(down.kind,'floor');assert.ok(Math.abs(down.point.z-3)<1e-5);
 const up=land.sweep({x:3,y:3,z:1.205},{x:3,y:3,z:3});assert.equal(up.kind,'ceiling');assert.ok(up.point.z+LAND_BODY.height<=3);
});
test('door authority checks floor, reach, restrictions and occupancy',()=>{
 const land=landFixture({solids:[[4.46,4,.08,1,1.205,2.955,1,'door:4:4:7']],doors:[['door:4:4:7',4.5,4.5,1.205,0,0,0,100]]});
 assert.equal(land.useDoor('door:4:4:7',{x:3.7,y:4.5,z:1.205},[]).ok,true);
 assert.equal(land.useDoor('door:4:4:7',{x:3.7,y:4.5,z:1.205},[{x:4.5,y:4.5,z:1.205}]).ok,false);
 assert.equal(land.useDoor('door:4:4:7',{x:3.7,y:4.5,z:4},[]).ok,false);
 assert.equal(land.useDoor('door:4:4:7',{x:15,y:4.5,z:1.205},[]).ok,false);
});
test('routes avoid solids and reject unreachable destinations',()=>{
 const land=landFixture({solids:[[5,0,.2,8,1.205,4,0,'wall']]}),path=land.route({x:3.5,y:3.5,z:1.205},{x:7.5,y:3.5,z:1.205});
 assert.ok(path.length>0);assert.ok(path.some(p=>p.y>8));assert.deepEqual(land.route({x:3,y:3,z:1.205},{x:80,y:80,z:1.205}),[]);
});
test('missing collision chunks stop traversal instead of producing holes',()=>{
 const land=landFixture(),r=land.move({x:31.7,y:3,z:1.205},{x:1,y:0},.5,4.2);assert.ok(r.point.x<32);assert.equal(r.loading,true);
});
test('death ashore retains the corpse position and respawn clears land support',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p',{team:'azure'});w.land=landFixture();a.terrainSupport='0:0/0';a.worldPosition={x:3,y:3,z:1.205};
 w.killActor(a,'test');assert.deepEqual(a.worldPosition,{x:3,y:3,z:1.205});w.crewStep(a,w.ships[0],.1);assert.deepEqual(a.worldPosition,{x:3,y:3,z:1.205});
 w.respawnActor(a);assert.equal(a.terrainSupport,null);assert.equal(a.worldPosition,null);
});
test('a replacement captain starts aboard instead of inheriting a departed land support',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p',{team:'azure',role:'engineer'});a.terrainSupport='0:0/0';a.worldPosition={x:3,y:3,z:1.205};w.leave('p');
 const next=w.join('next',{team:'azure',role:'engineer'});assert.equal(next.terrainSupport,null);assert.equal(next.worldPosition,null);
});
test('land locomotion remains inactive when the round finishes or input goes stale',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p',{team:'azure'});w.land=landFixture();a.terrainSupport='0:0/0';a.worldPosition={x:3,y:3,z:1.205};
 w.input('p',{moveX:1},1);w.time=1;w.crewStep(a,w.ships[0],.1);assert.equal(a.worldPosition.x,3);w.phase='finished';w.crewStep(a,w.ships[0],.1);assert.equal(a.moving,false);
});
test('small initial penetrations recover locally without teleporting through a wide obstacle',()=>{
 const land=landFixture({solids:[[5,0,.1,10,1.205,4,0,'wall']]}),p=land.recover({x:4.95,y:3,z:1.205});assert.ok(p.x<4.801);assert.ok(Math.abs(p.x-4.95)<.3);
});
test('a low step raises the feet before the body can enter its riser',()=>{
 const land=landFixture({solids:[[5,0,3,8,1.205,1.405,0,'step']]}),r=land.move({x:4,y:3,z:1.205},{x:1,y:0},.5,4.2);assert.ok(r.point.x>6);assert.equal(r.point.z,1.405);
});
test('a closed door pauses a route at its reachable side and opening resumes it',()=>{
 const id='door:4:4:7',land=landFixture({solids:[[4.46,0,.08,4,1.205,4,0,'wall-a'],[4.46,5,.08,27,1.205,4,0,'wall-b'],[4.46,4,.08,1,1.205,2.955,1,id]],doors:[[id,4.5,4.5,1.205,0,0,0,100]]}),start={x:3.5,y:4.5,z:1.205},goal={x:7.5,y:4.5,z:1.205};
 const waiting=land.route(start,goal);assert.equal(waiting.waitingDoor,id);assert.ok(waiting.every(p=>p.x<4.3));
 assert.equal(land.useDoor(id,start,[]).ok,true);const path=land.route(start,goal);assert.ok(path.length);assert.equal(path.waitingDoor,undefined);assert.equal(path.at(-1).x,goal.x);
});

test('explosions strike an ashore actor at the world position after its home ship moves',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p',{team:'azure'});w.land=landFixture();a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3,y:3,z:1.205});w.ships[0].x+=80;const hp=a.hp;
 w.cannonExplosion({x:3,y:3,z:1.7},'crimson');assert.ok(a.hp<hp);
});
test('land knockback lift launches into swept flight and lands without a floor penetration',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p',{team:'azure'});w.land=landFixture();a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3,y:3,z:1.205});
 w.knockbackActor(a,{x:3,y:0},.6);assert.ok(a.flight);assert.ok(a.flight.vz>0);assert.equal(a.terrainSupport,null);
 for(let t=0;t<2&&a.flight;t+=1/60){w.time+=1/60;w.crewStep(a,w.ships[0],1/60);}assert.ok(a.terrainSupport);assert.ok(Math.abs(a.worldPosition.z-1.205)<.001);
});

test('returning aboard a legacy caravel follows its raised helm deck and restores E use',()=>{
 const w=new FishingExpedition({bots:false}),a=w.join('p'),ship=w.ships[0];w.start();w.heroRuntime.landOnShip(a,ship,{x:0,y:1,z:.85});const helm=shipObjects(ship).find(o=>o.kind==='helm');
 for(let t=0;t<6;t+=1/60){w.input('p',{walkToX:helm.stand.x,walkToY:helm.stand.y});w.time+=1/60;w.crewStep(a,ship,1/60);}w.input('p',{interact:true,targetId:helm.id});w.crewStep(a,ship,1/60);assert.equal(a.stationId,'helm');
});

test('corners and ceilings stop the body while a continuous chunk seam preserves support',()=>{
 const land=landFixture({solids:[[5,0,.05,8,1.205,4,0,'east'],[0,5,8,.05,1.205,4,0,'north']]}),r=land.move({x:4,y:4,z:1.205},{x:1,y:1},1,20);assert.ok(r.point.x<4.801&&r.point.y<4.801);
 land.geometry.install('1:0',{surfaces:[[32,0,32,32,1.205,0,0,0,0,7]],solids:[],doors:[]});const seam=land.move({x:31,y:20,z:1.205},{x:1,y:0},1,3);assert.ok(seam.point.x>33);assert.ok(seam.support);assert.equal(seam.point.z,1.205);
 const low=landFixture({surfaces:[[0,0,32,32,1.205,0,0,0,0,7],[4,2,4,4,2.5,0,0,0,0,6]]});const head=low.move({x:3.5,y:3,z:1.205},{x:1,y:0},1,3);assert.ok(head.point.x<4);
});
test('steep roofs cannot support a standing actor and ledges start the existing water transition',()=>{
 const roof=landFixture({surfaces:[[0,0,3,4,1.205,0,4,4,0,7]]});assert.equal(roof.support({x:1.5,y:2,z:3.205}),null);
 const w=new ShipWarsMatch({bots:false}),a=w.join('p');w.land=landFixture({surfaces:[[0,0,4,4,1.205,0,0,0,0,7]]});a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3.8,y:3,z:1.205});w.input('p',{moveX:1});w.crewStep(a,w.ships[0],.1);assert.ok(a.flight);for(let t=0;t<2&&!a.dead&&!a.water;t+=1/60){w.time+=1/60;w.crewStep(a,w.ships[0],1/60);}assert.ok(a.dead||a.water);
});
test('a moving home ship cannot drag an ashore actor or change its support',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p');w.land=landFixture();a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3,y:3,z:1.205});const p=w.heroRuntime.point(a);w.ships[0].x+=30;w.ships[0].heading+=1;w.input('p',{});w.crewStep(a,w.ships[0],.1);assert.deepEqual(w.heroRuntime.point(a),p);
});
test('two-player door use is serialized, restricted doors stay closed and walls block reach',()=>{
 const id='door:4:4:7',data={solids:[[4.46,4,.08,1,1.205,2.955,1,id]],doors:[[id,4.5,4.5,1.205,0,0,0,100]]},land=landFixture(data),p={x:3.7,y:4.5,z:1.205};
 assert.equal(land.useDoor(id,p,[],1).ok,true);assert.equal(land.useDoor(id,p,[],1).ok,false);assert.equal(land.doors.get(id),true);assert.equal(land.useDoor(id,p,[{x:4.5,y:4.5,z:1.205}],2).ok,false);
 const restricted=landFixture({...data,doors:[[id,4.5,4.5,1.205,0,1,0,100]]});assert.match(restricted.useDoor(id,p,[],1).message,/restricted/);
 const behind=landFixture({...data,solids:[...data.solids,[4,4,.05,1,1.205,4,0,'wall']]});assert.match(behind.useDoor(id,p,[],1).message,/obstructed/);
});
test('floor-aware routes traverse stairs and reject a disconnected upper floor',()=>{
 const land=landFixture({surfaces:[[0,0,4,4,1.205,0,0,0,0,7],[4,0,2,4,1.205,0,1.75,1.75,0,7],[6,0,8,4,2.955,0,0,0,0,6],[16,0,4,4,5,0,0,0,0,5]]});const path=land.route({x:3.5,y:2,z:1.205},{x:7.5,y:2,z:2.955});assert.ok(path.length);assert.ok(path.some(p=>p.z>1.3&&p.z<2.8));assert.deepEqual(land.route({x:3.5,y:2,z:1.205},{x:17.5,y:2,z:5}),[]);
});
test('prediction reconciles jittered acknowledgements against a wall and resets on reconnect',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p');w.land=landFixture({solids:[[5,0,.05,32,1.205,4,0,'wall']]});a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:4.5,y:3,z:1.205});const walker=new LocalWalker();walker.land=w.land;walker.update(w.snapshot(),a.id,1000);walker.setInput({moveX:1,run:true},1000);walker.sent(1,1000);
 for(const now of [1080,1230,1270,1430]){w.time+=.1;w.input('p',{moveX:1,run:true},1);w.crewStep(a,w.ships[0],.1);walker.update(w.snapshot(),a.id,now);const p=walker.sample(now+50).worldPosition;assert.ok(p.x<=4.8001&&p.x>=4.4);}
 a.dead=true;a.deathTime=w.time;walker.update(w.snapshot(),a.id,1600);assert.equal(walker.sample(1700).moving,false);assert.equal(walker.commands.size,0);
});
test('rush uses the land sweep without dropping its existing combat impact',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p',{team:'azure',heroId:'marauder',heroUnlocks:['marauder']}),enemy=w.join('q',{team:'crimson'});w.land=landFixture({solids:[[5,0,.05,32,1.205,4,0,'wall']]});for(const [c,x]of [[a,3],[enemy,4]]){c.terrainSupport='0:0/0';w.heroRuntime.sync(c,{x,y:3,z:1.205});}const hp=enemy.hp;w.heroRuntime.innate(a,{aimX:20,aimY:3,aimZ:1.9});assert.ok(a.worldPosition.x<=4.8001);assert.ok(enemy.hp<hp);
});

test('collision streaming bounds concurrency, installs neighbouring chunks and disposes without late retention',async()=>{
 const parts=[],chunks=[];let at=0;for(let x=0;x<3;x++)for(let y=0;y<3;y++){const bytes=Buffer.from(JSON.stringify({surfaces:[[x*32,y*32,32,32,1.205,0,0,0,0,7]],solids:[],doors:[]}));parts.push(bytes);chunks.push([x,y,at,bytes.length]);at+=bytes.length;}const binary=Buffer.concat(parts),index={version:1,revision:'a'.repeat(64),size:32,width:96,height:96,chunks};
 const jobs=[];let active=0,peak=0;const client=new LandClient({fetchImpl:async(url,options)=>{if(url.includes('index'))return new Response(JSON.stringify(index));active++;peak=Math.max(peak,active);return new Promise((resolve,reject)=>{jobs.push(()=>{active--;const [,a,b]=/bytes=(\d+)-(\d+)/.exec(options.headers.Range);resolve(new Response(binary.subarray(Number(a),Number(b)+1),{status:206}));});options.signal.addEventListener('abort',()=>reject(Error('aborted')));});}});
 client.update({x:48,y:48,z:1.205},{revision:0,values:[]});client.source({url:'/land-index.json',revision:index.revision});await client.loading;const tick=()=>new Promise(resolve=>setImmediate(resolve));
 for(let n=0;n<20&&client.pending.size;n++){while(jobs.length)jobs.shift()();await tick();}assert.ok(peak<=2);assert.equal(client.stats.error,null);assert.equal(client.stats.pending,0);assert.ok(client.world.move({x:31.7,y:48,z:1.205},{x:1,y:0},.5,2).point.x>32);
 client.dispose();await tick();assert.equal(client.stats.bytes,0);assert.equal(client.world,null);
});
test('invalid streamed collision fails closed with a visible error instead of installing geometry',async()=>{
 const client=new LandClient({fetchImpl:async()=>new Response(JSON.stringify({version:1,revision:'b'.repeat(64)}))});client.source({url:'/land-index.json',revision:'a'.repeat(64)});await client.loading;assert.equal(client.stats.ready,false);assert.match(client.stats.error,/revision mismatch/);client.dispose();
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]},{readChunk:()=>{throw Error('corrupt');}});const world=new LandWorld(geometry);assert.equal(world.clearance({x:2,y:2,z:1.205}),false);assert.equal(world.move({x:2,y:2,z:1.205},{x:1,y:0},1,4).loading,true);assert.match(geometry.error,/unavailable/);assert.equal(world.ray({x:2,y:2,z:2},{x:8,y:2,z:2}).kind,'loading');
});

test('stale input stops a land route and drops a queued door press',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p');w.land=landFixture();a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3,y:3,z:1.205});w.input('p',{landTarget:{x:8,y:3,surfaceId:'0:0/0'}});assert.ok(a.landDestination);w.time=1;w.crewStep(a,w.ships[0],.1);assert.equal(a.worldPosition.x,3);assert.equal(a.landDestination,null);assert.equal(a.moving,false);
});

test('route planning yields to a shared node quota and cancellation releases pending search state',()=>{
 const land=landFixture({solids:[[5,0,.2,12,1.205,4,0,'wall']]}),goal={x:8,y:3,z:1.205},job=land.requestRoute('p',{x:3,y:3,z:1.205},goal);assert.equal(job.done,false);const other=land.requestRoute('q',{x:2,y:2,z:1.205},{x:9,y:2,z:1.205});
 assert.ok(land.advanceRoutes(4)<=4);assert.equal(job.done,false);assert.equal(other.done,false);land.cancelRoute('q');assert.equal(land.routeJobs.has('q'),false);
 for(let i=0;i<2048&&!job.done;i++)assert.ok(land.advanceRoutes(4)<=4);assert.ok(job.done);assert.ok(job.path.length);assert.equal(land.routeJobs.size,0);
});

test('server land destinations queue bounded planning and never serialize search internals',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p');w.land=landFixture();a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3,y:3,z:1.205});w.input('p',{landTarget:{x:12,y:3,surfaceId:'0:0/0'}},1);assert.ok(a.landRouting);assert.equal(a.landRouteJob.done,false);assert.equal(a.worldPosition.x,3);assert.equal(Object.hasOwn(w.snapshot().crew.find(c=>c.id===a.id),'landRouteJob'),false);
 for(let i=0;i<180&&a.landDestination;i++){w.time+=1/60;w.input('p',{},i+2);w.crewStep(a,w.ships[0],1/60);}assert.ok(a.worldPosition.x>10);w.input('p',{cancelWalk:true});assert.equal(w.land.routeJobs.size,0);assert.equal(a.landRouteJob,null);
});

test('held attacks keep aim facing while travelling during the attack cooldown',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('p');w.land=landFixture();a.terrainSupport='0:0/0';w.heroRuntime.sync(a,{x:3,y:3,z:1.205});for(let i=0;i<2;i++){w.time=i*.1;w.input('p',{moveX:1,fire:true,aimX:3,aimY:10,aimZ:1.9});w.crewStep(a,w.ships[0],.1);}assert.ok(a.facing>1.5&&a.facing<1.8);w.time=1;w.input('p',{moveX:1});w.crewStep(a,w.ships[0],.1);assert.equal(a.facing,0);
});

test('reconnection retries a failed collision sector without changing the authoritative revision',async()=>{
 const body=JSON.stringify({surfaces:[[0,0,32,32,1.205,0,0,0,0,7]],solids:[],doors:[]}),revision='a'.repeat(64);let attempts=0;const client=new LandClient({fetchImpl:async url=>url.includes('index')?new Response(JSON.stringify({version:1,revision,size:32,width:32,height:32,chunks:[[0,0,0,body.length]]})):(++attempts===1?Promise.reject(Error('offline')):new Response(body,{status:206}))});client.update({x:16,y:16,z:1.205},{revision:0,values:[]});client.source({url:'/land-index.json',revision});await client.loading;for(let n=0;n<4;n++)await new Promise(resolve=>setImmediate(resolve));assert.match(client.stats.error,/offline/);client.retry();for(let n=0;n<4;n++)await new Promise(resolve=>setImmediate(resolve));assert.equal(client.stats.error,null);assert.ok(client.world.support({x:16,y:16,z:1.205}));assert.equal(client.world.revision,revision);client.dispose();
});

test('manually zooming close to the local body fades it smoothly',()=>{assert.equal(cameraBodyOpacity(.85),0);assert.equal(cameraBodyOpacity(4),1);assert.ok(cameraBodyOpacity(1.35)>.4&&cameraBodyOpacity(1.35)<.6);});

test('server collision probes preserve exact bounds and refresh after chunk replacement',()=>{
 const source={surfaces:[[0,0,1,1,1,0,.25,.25,0,7],[1,0,1,1,1,0,0,0,0,7]],
  solids:[[.3,.4,.2,.2,1,2,0,'wall']],waters:[[1,.25,.5,.5,.95,7]],doors:[]};
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]},{readChunk:()=>source});
 for(const x of [.2,.45,.75,1,1.3])for(const z of [.95,1.1,1.3]){
  const bounds=[x,.3,x+.1,.7,z-.05,z+.05,7];
  assert.deepEqual(geometry.query(...bounds),geometry.placedQuery(...bounds));
 }
 const before=geometry.query(.32,.42,.45,.55,1,2,7);
 before.solids[0][4]=99;
 assert.equal(geometry.query(.32,.42,.45,.55,1,2,7).solids[0][4],1);
 geometry.install('0:0',{...source,solids:[]});
 assert.deepEqual(geometry.query(.32,.42,.45,.55,1,2,7).solids,[]);
});
