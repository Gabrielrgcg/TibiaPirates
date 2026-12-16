import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadMainland} from '../mainland.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {validateCoastWorld} from '../../fishing/src/coast-world.mjs';
import {decodeSceneryPlacements,validateSceneryIndex} from '../../fishing/src/world-scenery.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';

const directory=resolve(process.argv[2]??'assets/map/mainland'),output=resolve(process.argv[3]??'build/expanded-map-review');mkdirSync(output,{recursive:true});
const read=file=>JSON.parse(readFileSync(resolve(directory,file))),inventory=read('inventory.json'),manifest=read('manifest.json'),world=new FishingExpedition({coastalMap:loadMainland({enabled:true,directory}).profile,bots:false}),land=world.land,actor=world.join('review'),report={floors:Array(16).fill(0),passages:{},rookJourney:[],deepest:null};world.start();
assert.deepEqual(manifest.floors,[0,15]);assert.ok(inventory.townSeeds.includes('Rookgaard'));assert.ok(inventory.selectedFloorTiles.every(n=>n>0));
for(const region of manifest.worldRegions){const data=validateCoastWorld(read(region.filename));for(const chunk of data.chunks)for(const r of chunk.records)report.floors[r[2]]++;}assert.ok(report.floors.every(n=>n>0));
const scenery=validateSceneryIndex(read('scenery/index.json')),bytes=readFileSync(resolve(directory,'scenery/placements.bin'));let instances=0;for(const s of scenery.sectors){const items=decodeSceneryPlacements(bytes.subarray(s[2],s[2]+s[3]),scenery.models.length);instances+=items.length;}report.scenery={models:scenery.models.length,instances};
for(const r of land.geometry.index.passages??[]){const p={x:r[5],y:r[6],z:r[7]},support=land.support(p,{rise:1,drop:.1});const state=r[10]?'restricted':land.passageLanding(r)?'clear':'blocked';report.passages[state]=(report.passages[state]??0)+1;}
let sequence=0;function step(input,seconds=.1){for(let i=0;i<Math.ceil(seconds*60);i++){if(i%6===0)world.input('review',input,++sequence);world.time+=1/60;world.crewStep(actor,world.ships[0],1/60);assert.equal(actor.dead,false);}}
function seed(p){const support=land.support(p,{rise:1,drop:.1});assert.ok(support);p={...p,z:support.z};assert.ok(land.clearance(p));actor.flight=actor.water=actor.supportShipId=actor.supportLocal=null;actor.terrainSupport=support.id;actor.groundSurface={id:support.id,floor:support.floor};world.heroRuntime.sync(actor,p);step({});}
const rook=read('waypoints.json').find(c=>c.id==='rookgaard'),down=land.geometry.index.passages.filter(r=>r[4]===7&&r[8]===8&&!r[10]).sort((a,b)=>Math.hypot(a[1]-rook.view.x,a[2]-rook.view.y)-Math.hypot(b[1]-rook.view.x,b[2]-rook.view.y))[0];assert.ok(down);
seed({x:down[1],y:down[2],z:down[3]});report.rookJourney.push({name:'Rookgaard sewer entrance',point:world.heroRuntime.point(actor)});step({interact:true,targetId:down[0]});step({});assert.equal(actor.groundSurface.floor,8);report.rookJourney.push({name:'Descended with E',point:world.heroRuntime.point(actor)});
step({jumpTap:true},1/60);step({},1.2);assert.equal(actor.water,null);assert.equal(actor.groundSurface.floor,8);
const up=land.interaction(world.heroRuntime.point(actor));assert.ok(up&&up.kind==='ladder');step({interact:true,targetId:up.id});step({});assert.equal(actor.groundSurface.floor,7);report.rookJourney.push({name:'Climbed out with E',point:world.heroRuntime.point(actor)});
for(const floor of [9,10,11,12,13,14,15]){let point;for(const key of land.geometry.descriptors.keys()){const [x,y]=key.split(':').map(Number),data=land.geometry.query(x*32,y*32,(x+1)*32-1e-5,(y+1)*32-1e-5);for(const s of data.surfaces){if(s.r[9]!==floor||s.r.slice(5,9).some(Boolean))continue;const p={x:s.r[0]+.5,y:s.r[1]+.5,z:s.r[4]};if(land.clearance(p)){const moved=land.move(p,{x:1,y:0},.3,4.2);if(moved.support?.floor===floor&&moved.point.x-p.x>1.1){point=p;break;}}}if(point)break;}assert.ok(point,'walkable floor '+floor);seed(point);step({moveX:1,run:true},.2);step({jumpTap:true},1/60);step({},1.2);assert.equal(actor.water,null);assert.equal(actor.dead,false);assert.ok(actor.terrainSupport,'grounded after floor '+floor+' jump');assert.ok(Math.abs(actor.worldPosition.z-landFloorHeight(floor))<1.01);report.deepest={floor,point:world.heroRuntime.point(actor)};}
report.passed=true;writeFileSync(resolve(output,'expanded-map.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
