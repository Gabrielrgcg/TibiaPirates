import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import {HeroAppearancePainter} from '../src/hero-appearance.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {screenPathVisible,worldBoxVisible} from '../src/render-visibility.mjs';
import {MythicMarineRenderer} from '../src/mythic-renderer.mjs';
import {environmentState,crewLight,p45Light} from '../src/environment-state.mjs';
import {splashGeometry,waterSplash} from '../src/water-splash.mjs';
import {FishingRenderer} from '../../fishing/src/renderer.mjs';
import {PerspectiveRenderer} from '../../fishing/src/perspective-renderer.mjs';
import {personalSnapshot} from '../src/personal-spotting.mjs';
import {TerrainFoundations} from '../src/terrain-foundations.mjs';

const library=()=>({enemies:false,create(id){return {heroId:id,root:new THREE.Group(),animator:{clip:null,time:0},ragdoll:{active:false},update(){},dispose(){}};},dispose(){}});

test('independently spotted floating crew render in both cameras without exposing their distant ship',t=>{
 const canvas=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('observer',{team:'azure'}),own=world.ships[0],enemy=world.ships[1],body=world.crew.find(a=>a.team==='coral');
 Object.assign(enemy,{x:own.x+300,y:own.y});Object.assign(body,{dead:true,deathTime:0,water:{x:own.x+1,y:own.y,z:0}});
 const state=personalSnapshot(world.snapshot(),actor.id);assert.equal(state.ships.length,1);assert.ok(state.crew.some(a=>a.id===body.id));
 const drawn=new Set(),renderer=new ShipWarsRenderer(canvas.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(ctx,a){drawn.add(a.id);}}});t.after(()=>renderer.dispose());
 renderer.update(state,actor.id);renderer.frame(renderer.received+100);assert.ok(drawn.has(body.id),'P45 renders the independently detected body');
 const requested=new Set(),host={selected:actor.id,before:{crew:[]},crewPosition:ShipWarsRenderer.prototype.crewPosition,seaLevelAt:()=>0,outfitPainter:{raster:{size:128},perspectiveTile(a){requested.add(a.id);return null;}}};
 PerspectiveRenderer.prototype.crew.call({host,crews:new Map(),crewAtlas:{begin(){},flush(){}}},{state,ships:state.ships,alpha:1,now:1000,player:actor});
 assert.ok(requested.has(body.id),'third person renders the independently detected body');
});
function gpu(){
 const reads=[];return {reads,domElement:{addEventListener(){},removeEventListener(){}},setPixelRatio(){},setSize(){},setClearColor(){},setRenderTarget(){},clear(){},render(){},dispose(){},forceContextLoss(){},
 readRenderTargetPixels(target,x,y,w,h,raw){reads.push({w,h});raw.fill(0);for(let i=0;i<w*h;i++)raw.set([120,80,40,255],i*4);}};
}
test('a visible actor recaptures its pose when atlas culling assigns it a different region',t=>{
 installCanvas(t);const renderer=gpu(),painter=new HeroAppearancePainter(library(),{renderer}),target=new THREE.WebGLRenderTarget(512,512),camera=new THREE.PerspectiveCamera(70,1,.025,90);camera.position.set(0,2,5);camera.lookAt(0,1,0);camera.updateMatrixWorld();t.after(()=>{target.dispose();painter.dispose();});
 const actor={id:'p',heroId:'corsair',facing:0},foot={x:0,y:0,z:0};let region={x:0,y:0,width:128,height:128};const surface=()=>({renderer,target,region});
 assert(painter.perspectiveTile(actor,1000,camera,foot,800,800,surface));assert.equal(painter.renders,1);region={...region,x:128};assert(painter.perspectiveTile(actor,1000,camera,foot,800,800,surface));assert.equal(painter.renders,2,'a recycled tile must receive this actor even with an unchanged pose and camera');painter.perspectiveTile(actor,1000,camera,foot,800,800,surface);assert.equal(painter.renders,2);
});

test('P45 crew rejects logical viewport edges at low and high backing ratios before allocating a rig',t=>{
 const browser=installCanvas(t),renderer=gpu(),painter=new HeroAppearancePainter(library(),{renderer});t.after(()=>painter.dispose());
 for(const ratio of [.75,1,1.5]){
  const ctx={...browser.context,canvas:{width:100*ratio,height:80*ratio},save(){},restore(){},drawImage(){},globalAlpha:1};
  for(const [x,y] of [[200,40],[50,180],[-200,40],[50,-180]])assert.equal(painter.draw(ctx,{id:'hidden',heroId:'corsair'},x,y,1,0,1,{width:100,height:80}),false);
  assert.equal(painter.entries.size,0);
  assert.equal(painter.draw(ctx,{id:'crossing',heroId:'corsair'},110,40,1,0,1,{width:100,height:80}),true);
  painter.release('crossing');
 }
});

test('screen-crossing ropes, splash droplets and large articulated bounds survive conservative culling',()=>{
 const view={width:100,height:80,project:(x,y,z=0)=>({x:50+x-z*.5,y:40-y-z*.5})};
 assert.equal(screenPathVisible(view,[{x:-100,y:40},{x:200,y:40}]),true);
 assert.equal(screenPathVisible(view,[{x:10,y:-100},{x:20,y:-120},{x:20,y:120}]),true,'sag/control point can cross the view');
 assert.equal(screenPathVisible(view,[{x:-100,y:-10},{x:-50,y:-10}]),false);
 assert.equal(worldBoxVisible(view,{x:-200,y:-1,z:0},{x:200,y:1,z:0}),true);
 const marine=Object.assign(Object.create(MythicMarineRenderer.prototype),view);
 assert.equal(marine.creatureP45Visible({serpentine:true,width:5,bodyPath:[{x:500,y:0,z:0},{x:0,y:0,z:0}]}),true,'offscreen head cannot hide a visible tail');
 assert.equal(marine.armP45Visible({x:5000,y:5000,z:0,reach:22}),false);
 assert.equal(marine.armP45Visible({x:100,y:0,z:0,reach:22,tip:{x:0,y:0,z:4}}),true);
 for(const scale of [.3,1,3])for(const age of [.01,.2,.6,1.2,1.59]){
  const event={...waterSplash({x:0,y:0,z:0},{vz:-8},42,scale),age},g=splashGeometry(event),radius=Math.max(2.6*scale,2.85*scale*age)+.06*scale;
  for(const p of [...g.lines.flat(),...g.triangles.flat(),...g.droplets])assert.ok(Math.abs(p.x)<=radius&&Math.abs(p.y)<=radius&&p.z>=0&&p.z<=2.4*scale,'splash culling must enclose every generated point');
 }
});

test('night/weather state is shared, deterministic and retains readable exposure',()=>{
 const noon=environmentState(0),night=environmentState(300),storm=environmentState(0,{weather:{darkness:.32}});
 assert.equal(crewLight(noon),1);assert.equal(crewLight(night),.5);assert.equal(storm.storm,1);
 assert.deepEqual(p45Light(noon),[1,1,1]);assert.ok(p45Light(night).every(c=>c>=.69&&c<=.74));
 assert.ok(Math.abs(p45Light(night)[2]-.735356983)<1e-8,'half linear exposure remains readable after sRGB conversion');
 assert.deepEqual(environmentState(300),environmentState(900));
 assert.deepEqual(environmentState(0,undefined,'night'),night);
});

test('deck geometry survives translation and rebuilds on exact heading or topology changes',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('deck-cache');
 const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
 const ship=world.ships[0],render=()=>{renderer.update(world.snapshot(),actor.id);renderer.frame(renderer.received+100);return renderer.blueprints.get(ship.id);};
 const first=render(),geometry=first.deckGeometry,builds=geometry.builds,heading=geometry.heading;
 ship.x+=1;assert.equal(render(),first);assert.equal(first.deckGeometry,geometry);assert.equal(geometry.builds,builds,'translation reuses rotated vertices');
 ship.heading+=.0001;render();assert.notEqual(geometry.heading,heading,'no directional snapping');assert.ok(geometry.builds>builds,'rotation updates deck geometry');
 ship.deckRevision++;const changed=render();assert.notEqual(changed,first,'deck holes/topology invalidate partitions');assert.notEqual(changed.deckGeometry,geometry);
 renderer.dispose();assert.equal(renderer.blueprints.size,0,'disposing the renderer releases deck geometry');
});

test('environment composite precedes readable crew labels and minimap, after world objects',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('lighting-order');
 const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){order.push('crew');}}});t.after(()=>renderer.dispose());
 const order=[];renderer.drawEnvironmentLighting=()=>order.push('lighting');renderer.drawShipLabel=()=>order.push('ship label');renderer.drawMinimap=()=>order.push('minimap');
 browser.context.fillText=text=>{if(text==='YOU')order.push('crew label');};
 renderer.update(world.snapshot(),actor.id);renderer.frame(renderer.received+100);
 assert.ok(order.indexOf('crew')<order.indexOf('lighting'));assert.ok(order.indexOf('lighting')<order.indexOf('crew label'));assert.ok(order.indexOf('lighting')<order.indexOf('ship label'));assert.ok(order.indexOf('lighting')<order.indexOf('minimap'));
});

test('P45 changed crew share one exact native readback and unchanged frames do not read',t=>{
 const browser=installCanvas(t),renderer=gpu(),painter=new HeroAppearancePainter(library(),{renderer});t.after(()=>painter.dispose());
 const actors=Array.from({length:5},(_,i)=>({id:'actor'+i,heroId:'corsair'}));
 painter.beginFrame(actors,0,'voyage');painter.prepareP45(actors,0);
 assert.equal(renderer.reads.length,1);assert.equal(painter.p45Readback.frameReads,1);
 for(const actor of actors){const entry=painter.entries.get(actor.id);assert.equal(entry.image.width,128);assert.equal(entry.image.height,128);painter.draw(browser.context,actor,100,100,1,0);}
 assert.equal(renderer.reads.length,1,'compositing uses prepared images');
 painter.entries.get(actors[0].id).perspectiveCadence='old-perspective-frame';
 painter.beginFrame(actors,16,'voyage');painter.prepareP45(actors,16);assert.equal(renderer.reads.length,1);assert.equal(painter.p45Readback.frameReads,0);
 assert.equal(painter.entries.get(actors[0].id).perspectiveCadence,null,'P45 preparation invalidates perspective captures during crossfades');
 actors[0].facing=.3;painter.beginFrame(actors,32,'voyage');painter.prepareP45(actors,32);assert.equal(renderer.reads.length,2,'changed facing invalidates one tile');
 assert.deepEqual(renderer.reads.at(-1),{w:128,h:128},'one changed actor transfers only its native tile');
 const instance=painter.entries.get(actors[4].id).instance;let released=false;instance.dispose=()=>released=true;
 painter.beginFrame(actors.slice(0,4),48,'voyage');assert.equal(released,true);
});

test('both naval and fishing reject distant arms before solving their skeleton',t=>{
 const browser=installCanvas(t),state={time:0,map:{islands:[]}};
 for(const Renderer of [MythicMarineRenderer,FishingRenderer]){
  const view=Object.assign(Object.create(Renderer.prototype),{width:100,height:80,unit:1,camera:{zoom:1},ctx:browser.context,waterInstances:new Map(),viewCreatures:[],viewArms:[{id:'far',x:10000,y:10000,z:0,reach:22}],viewEncounters:[],viewShips:[],painter:{models:new Map()},water:{},waterBodies:{prepare(){},reflectionView(){},request(){assert.fail('offscreen raster requested');}},
   terrainFoundations:new TerrainFoundations(),seaLevelAt:()=>0,project:(x,y,z=0)=>({x:50+x-z*.5,y:40-y-z*.5}),tentaclePose(){assert.fail('offscreen skeleton solved');},clipAboveWaterHulls(){},drawEncounterWater(){}});
  view.drawWaterEntities({state,u:1});assert.equal(view.waterInstances.size,0);
 }
});

test('an empty P45 water pass retires old bodies without building or applying ship hull clips',()=>{
 let prepared=false;
 const view=Object.assign(Object.create(MythicMarineRenderer.prototype),{
  waterInstances:new Map([['old',{}]]),viewCreatures:[],viewArms:[],
  collectWaterTerrain(){},waterReflection:()=>null,waterOwners:()=>new Set(),
  waterBodies:{prepare(bodies){assert.deepEqual(bodies,[]);prepared=true;}},
  ctx:{save(){assert.fail('empty water must not enter a clip scope');}},
  clipAboveWaterHulls(){assert.fail('empty water must not project ship hulls');}
 });
 view.drawWaterEntities({state:{time:1},u:32});
 assert(prepared,'old water resources still retire');
});

test('P45 never constructs draw entries for wholly offscreen splash or non-tethered shots',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('render-budget');
 const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
 let splashes=0,shots=0;renderer.drawSplash=()=>splashes++;renderer.drawProjectile=()=>shots++;
 const state=world.snapshot();state.effects=[{id:'offscreen',kind:'splash',x:-10000,y:-10000,z:0,age:.2,life:1.6,scale:3}];
 state.projectiles=[{id:'offscreen',kind:'cannon',x:-10000,y:-10000,z:1,vx:1,vy:1,vz:0}];
 renderer.update(state,actor.id);renderer.frame(renderer.received+100);
 assert.equal(splashes,0);assert.equal(shots,0);
});

test('partially visible crew labels survive when their native image is outside the screen',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('edge-label');let prepared,labels=0;
 const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{raster:{size:128,x:80,y:80},draw(){},prepareP45(actors){prepared=actors.length;}}});t.after(()=>renderer.dispose());
 renderer.project=()=>({x:-15,y:40});renderer.unit=2;renderer.width=100;renderer.height=80;renderer.drawCrew=()=>labels++;
 renderer.update(world.snapshot(),actor.id);renderer.frame(renderer.received+100);
 assert.ok(labels>0,'visible labels still enter the overlay pass');assert.equal(prepared,0,'offscreen native images do not allocate or rasterize');
});

test('frame team lookups preserve first-ship selection and stats discard inactive P45 work',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('team-lookup');
 const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
 const state=world.snapshot();state.ships.push({...state.ships[0],id:'another-azure',x:10000});renderer.update(state,actor.id);renderer.frame(renderer.received+100);
 assert.equal(renderer.frameShipsByTeam.get('azure').id,state.ships[0].id);assert.ok(renderer.renderStats().drawEntries>0);
 renderer.renderAlternate=()=>true;renderer.frame(renderer.received+120);assert.equal(renderer.renderStats().drawEntries,undefined);
});
