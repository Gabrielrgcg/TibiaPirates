import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportShoreProfile,validateShoreProfile,profileHeight} from '../src/shore-profile.mjs';
import {profiledShoreVertices,shoreHeight,shoreTriangles,shoreStandard,validShoreStandard} from '../src/shore-banks.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {sampleOceanEffects} from '../src/ocean-effects.mjs';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {buildWorldLayout} from '../../fishing/src/coast-world.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';
import {coastWorldGeometry,coastChunkBytes} from '../../fishing/src/coast-world-view.mjs';

test('an unstitched bank reuses its profile when the cardinal shore covers the diagonal',()=>{
 const profile=exportShoreProfile(controls);
 assert.strictEqual(profiledShoreVertices(8,7,[],profile),profiledShoreVertices(8|1,7,[],profile));
 assert.notStrictEqual(profiledShoreVertices(8,7,[],profile),profiledShoreVertices(8|4,7,[],profile));
});

const controls={width:32,inclination:45,seaLevel:0,handles:[[.25,.85],[.75,.15]]};
test('numeric shoreline contract retains authored curvature and actual sea level without artwork',()=>{
 const p=exportShoreProfile(controls);assert.equal(p.run,1);assert.ok(Math.abs(p.fall-1)<1e-9);assert.equal(p.seaLevel,0);assert.equal(p.samples.length,65);validateShoreProfile(JSON.parse(JSON.stringify(p)));
 assert.equal(profileHeight(p,0,1.205,0),1.205);assert.ok(Math.abs(profileHeight(p,.5,1.205,0)-.705)<.001);
 const changed=exportShoreProfile({...controls,handles:[[.25,1],[.75,.9]],seaLevel:16});assert.equal(changed.seaLevel,.5);assert.ok(profileHeight(changed,.5,1.205,.5)>.705);assert.equal(profileHeight(p,8,1.205,0),-.5);
 assert.equal(JSON.stringify(p).includes('image'),false);
});
test('profile contracts reject malformed, oversized and unbounded terrain',()=>{
 for(const change of [{run:NaN},{seaLevel:9},{samples:[[0,0],[0,1]]},{version:2}])assert.throws(()=>validateShoreProfile({...exportShoreProfile(controls),...change}));
 assert.throws(()=>exportShoreProfile({...controls,inclination:1}),/reach|8 m/);
});
test('straight, outer and inner corners rotate the same authored cross-section',()=>{
 const p=exportShoreProfile({...controls,handles:[[.2,1],[.8,.8]]});
 for(const [a,b]of [[8,2],[1,4],[10,18]])for(const u of [.1,.3,.7,.9])for(const v of [.1,.4,.8])assert.ok(Math.abs(shoreHeight(a,7,u,v,p)-shoreHeight(b,7,1-v,u,p))<1e-8);
 assert.notEqual(shoreHeight(8,7,.5,.5,p),shoreHeight(8,7,.5,.5));
 assert.ok(shoreTriangles(8,7,null,p).length<64,'straight curves use strips, not a dense square grid');
});
test('profiled rendered banks and packed collision use identical triangles and byte accounting',()=>{
 const profile=exportShoreProfile({...controls,inclination:30}),g=new LandGeometry({version:1,revision:'a'.repeat(64),shoreline:shoreStandard(profile),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[4,4,7,4644,8]]});
 const chunk={shoreProfile:profile,records:[[4,4,7,22,0,4644,0,0,0,0,8]]},world={origin:{x:0,y:9},shoreline:shoreStandard(profile),atlas:{width:1020,height:34},materials:[[0,0,0]]};
 const mesh=coastWorldGeometry(chunk,world,[0,7]),positions=mesh.attributes.position,bank=g.cache.get('0:0').banks;
 assert.equal(positions.array.byteLength+mesh.attributes.normal.array.byteLength+mesh.attributes.uv.array.byteLength,coastChunkBytes(chunk,[0,7]));
 for(let i=0;i<bank.length;i++)for(const [x,y,z]of bank.get(i).r.triangle){let found=false;for(let j=0;j<positions.count;j++)if(Math.abs(positions.getX(j)-x)<1e-6&&Math.abs(-positions.getZ(j)-y)<1e-6&&Math.abs(positions.getY(j)-z)<1e-6)found=true;assert.ok(found);}
 const land=new LandWorld(g);assert.ok(land.support({x:4.25,y:4.5,z:shoreHeight(8,7,.25,.5,profile)}));mesh.dispose();g.clear();
});


test('actual water offset leaves authored terrain fixed on every floor and corner',()=>{
 const a=exportShoreProfile(controls),b=exportShoreProfile({...controls,seaLevel:16});assert.equal(a.reach,b.reach);
 for(const mask of [1,2,8,10,18,256|8,512|8])for(const floor of [7,8,9])for(const u of [0,.2,.5,1])for(const v of [0,.4,1])assert.equal(shoreHeight(mask,floor,u,v,a),shoreHeight(mask,floor,u,v,b));
 assert.equal(sampleOceanEffects({x:10,y:20},0,{waves:[],seaLevel:b.seaLevel}).height,.5);
});


test('raised game sea floods flat ground through authoritative water entry',()=>{
 const p=exportShoreProfile({...controls,seaLevel:48}),map={version:1,id:'shore-test',name:'Shore test',width:256,height:256,cellSize:2,rects:[],props:[],ports:[{id:'port',name:'Port',x:120,y:120,radius:20,heading:0}],shoreline:shoreStandard(p)};
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},coastalMap:map}),a=w.join('p'),g=new LandGeometry({version:1,revision:'a'.repeat(64),shoreline:shoreStandard(p),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[[3,4,1,1,1.205,0,0,0,0,7]],solids:[],doors:[]});w.land=new LandWorld(g);a.terrainSupport='flat';w.heroRuntime.sync(a,{x:3.3,y:4.5,z:1.205});let calls=0;w.overboard=actor=>{calls++;actor.water={};};w.heroRuntime.walkLand(a,{moveX:1},.01);assert.equal(calls,1);assert.equal(a.water.surfaceZ,1.5);assert.equal(w.snapshot('p').oceanEffects.seaLevel,1.5);g.clear();
});


test('steep wide curves retain the authored height within 3 mm without dense square grids',()=>{
 const p=exportShoreProfile({...controls,width:128,inclination:80}),mesh=shoreTriangles(8,7,null,p);
 for(let i=1;i<100;i++){const x=i/100,y=.37,t=mesh.find(t=>{const [a,b,c]=t,den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]),u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den,v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den;return u>=-1e-8&&v>=-1e-8&&u+v<=1+1e-8;});assert(t);const [a,b,c]=t,den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]),u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den,v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den;assert.ok(Math.abs(a[2]*u+b[2]*v+c[2]*(1-u-v)-shoreHeight(8,7,x,y,p))<.003);}
 assert(mesh.length<64);
});


test('surface sea settings leave cave water and lava at their original levels',()=>{
 const profile=exportShoreProfile({...controls,seaLevel:16}),catalog=new Map([[1,{name:'water',flags:1}],[2,{name:'lava',flags:1}]]),tiles=[1,2].map((id,x)=>({x,y:0,z:8,items:[{id}]})),records=buildWorldLayout(tiles,catalog,{x:0,y:0},profile),base=landFloorHeight(8)-.1;
 assert.equal(records[0].height,base);assert.equal(records[1].height,base);
 const chunk={records:[[0,0,8,25,0,1,0,0,0,0],[1,0,8,25,0,2,0,0,0,0]]},world={shoreline:shoreStandard(profile),waterItems:[1],origin:{x:0,y:1},atlas:{width:1020,height:34},materials:[[0,0,0]]},mesh=coastWorldGeometry(chunk,world,[8,8]),positions=mesh.attributes.position;
 assert.ok(Math.abs(positions.getY(0)-base)<1e-7);assert.ok(Math.abs(positions.getY(6)-base)<1e-7);mesh.dispose();
});

test('authored banks keep native curve distances even when legacy narrow-channel flags are present',()=>{
 const p=exportShoreProfile({...controls,inclination:30,seaLevel:20});
 for(const flags of [512,1024])for(const mask of [8,24,66])for(const u of [.1,.25,.5,.75,.9])for(const v of [.2,.5,.8])assert.equal(shoreHeight(mask|flags,7,u,v,p),shoreHeight(mask,7,u,v,p));
 assert.equal(shoreHeight(24|512,7,.25,.5,p),profileHeight(p,.25,1.205,0));
 const a=shoreTriangles(8,7,null,p),b=shoreTriangles(8|512,7,null,p);assert.deepEqual(a,b,'Rendered and collision triangle strips must keep the authored run');
});

test('exact-curve exports reject the previous compressed profile geometry version',()=>{const p=exportShoreProfile(controls),value=shoreStandard(p);assert.equal(value.version,4);assert(validShoreStandard(value));assert.equal(validShoreStandard({...value,version:3}),false);});

test('authored narrow streams keep their true width and may stay above the chosen sea level',()=>{
 const p=exportShoreProfile({...controls,inclination:30,seaLevel:20}),tiles=[],catalog=new Map([[1,{name:'grass',flags:1}],[493,{name:'water',flags:1}],[4644,{name:'shallow water',flags:2}]]);
 for(let x=0;x<8;x++)for(let y=0;y<8;y++)tiles.push({x,y,z:7,items:Math.abs(x-y)>1?[{id:1},{id:4644}]:[{id:493}]});
 const banks=buildWorldLayout(tiles,catalog,{x:0,y:0},p).filter(r=>r.shore);assert(banks.length);assert(banks.every(r=>!(r.shore&(512|1024))));assert(banks.some(r=>shoreHeight(r.shore,7,.5,.5,p)>p.seaLevel));
});
