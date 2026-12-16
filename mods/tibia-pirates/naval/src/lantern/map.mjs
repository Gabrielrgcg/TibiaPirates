import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {LandWorld,attachLand,registerLand,surfaceHeight} from '../land-world.mjs';
import {validateCoastalMap,coastalWaterPoint,coastBlocked} from '../coastal-map.mjs';
import {loadMainland} from '../../mainland.mjs';
import {CITIES,ROOK_SITES,ROOK_SPAWN} from './catalog.mjs';
import {mapFrame,translatePosition,STORY_FRAME} from './coordinates.mjs';
import {landFloorHeight} from '../land-surfaces.mjs';

export const LANTERN_DIRECTORY=resolve(import.meta.dirname,'../../../../../assets/map/lantern');
export function loadLanternMainland({directory=LANTERN_DIRECTORY}={}){
 try{
  const lanternLayout=JSON.parse(readFileSync(resolve(directory,'lantern-layout.json'))),inventory=JSON.parse(readFileSync(resolve(directory,'inventory.json')));
  if(![1,2].includes(lanternLayout.version)||!inventory.townSeeds?.includes('Rookgaard')||lanternLayout.sourceSha256!==inventory.sourceSha256)throw Error('Original Rookgaard is absent from this export.');
  mapFrame(lanternLayout);
  if(lanternLayout.version===2&&(inventory.version!==2||inventory.sourceBounds.z1!==0||inventory.sourceBounds.z2!==15))throw Error('Lantern Sea requires all source floors 0–15.');
  return {...loadMainland({enabled:true,directory,publicPrefix:'/lantern'}),lanternLayout,landBytes:readFileSync(resolve(directory,'land-sectors.bin'))};
 }catch(error){throw Error('Native Rookgaard unavailable. Run npm run pirates:lantern:build. '+error.message);}
}
export function sourceToWorld(source,layout){return {x:layout.origin.x+source.x-layout.sourceBounds.x1+.5,y:layout.origin.y-(source.y-layout.sourceBounds.y1+.5),z:landFloorHeight(source.z)};}

/** The exact native mainland + Rookgaard export; never substitutes authored terrain. */
export function createLanternMap({mainland}={}){
 if(!mainland?.lanternLayout||!mainland.profile)throw Error('Lantern Sea requires the native Rookgaard export.');
 const layout=mainland.lanternLayout,base=mainland.profile,temp={map:{}};attachLand(temp,base);if(!temp.land)throw Error('Native Rookgaard collision is required.');
 const geometry=temp.land.geometry,land=new LandWorld(geometry),frame=mapFrame(layout);
 const profile=validateCoastalMap({...base,id:'lantern-sea',name:'The Lantern Sea'});
 registerLand(profile,geometry);
 const candidates=(point,radius)=>geometry.query(point.x-radius,point.y-radius,point.x+radius,point.y+radius).surfaces.map(s=>{
  const x=Math.max(s.r[0]+.35,Math.min(s.r[0]+s.r[2]-.35,point.x)),y=Math.max(s.r[1]+.35,Math.min(s.r[1]+s.r[3]-.35,point.y)),z=surfaceHeight(s.r,x,y);
  return {x,y,z,score:Math.hypot(x-point.x,y-point.y)+Math.abs(z-point.z)*8};
 }).sort((a,b)=>a.score-b.score);
 const safePoint=(point,radius=10)=>{
  for(const p of candidates(point,radius))if(Math.abs(p.z-point.z)<1&&land.support(p)&&land.clearance(p))return {x:p.x,y:p.y,z:p.z};
  throw Error('No clear native ground near '+point.x+','+point.y);
 };
 const desired=sourceToWorld(ROOK_SITES.find(s=>s.id==='mara').source,layout);let landing;
 for(const p of candidates(desired,35)){
  if(Math.abs(p.z-1.205)>.05||!land.clearance(p))continue;const berth=coastalWaterPoint(profile,p,6);
  if(Math.hypot(berth.x-p.x,berth.y-p.y)<=18){landing={point:{x:p.x,y:p.y,z:p.z},berth:{x:berth.x,y:berth.y,heading:Math.atan2(p.y-berth.y,p.x-berth.x)}};break;}
 }
 if(!landing)throw Error('Rookgaard needs an accessible native shore for the small boat.');
 const rook={...CITIES[0],...landing,spawn:safePoint(sourceToWorld(ROOK_SPAWN,layout),2)};
 const cities=[rook,...CITIES.slice(1).map(c=>({...c,point:safePoint(translatePosition(c.point,STORY_FRAME,frame),32),berth:c.berth?translatePosition(c.berth,STORY_FRAME,frame):null}))];
 const sites=ROOK_SITES.map(site=>{
  if(site.ship)return {...site};let p=sourceToWorld(site.source,layout);
  if(['mara','fishing-spot','ivo'].includes(site.id))p=rook.point;
  else if(site.id.startsWith('hull-'))p=safePoint({...rook.point,x:rook.point.x+(['hull-bow','hull-middle','hull-stern'].indexOf(site.id)-1)*.7},3);
  else if(site.id==='rook-dock')p={...rook.berth,z:0};
  else p=site.sea?{...coastalWaterPoint(profile,p,12),z:0}:safePoint(p,site.id==='final-beacon'?32:12);
  return {...site,...p};
 });
 sites.push(...cities.slice(1).flatMap(c=>[
  {id:c.npc,name:c.person+' · '+c.role,...c.point,npc:true,city:c.id},
  {id:c.id+'-clue',name:c.name+' · Lost lighthouse clue',...safePoint({...c.point,x:c.point.x+12,y:c.point.y+8},16),city:c.id},
  {id:c.id+'-beacon',name:c.name+' · Beacon',...safePoint({...c.point,x:c.point.x-12,y:c.point.y+10},16),city:c.id},
 ]));
 const berths=[rook.berth];for(let r=16;r<80&&berths.length<2;r+=6)for(let i=0;i<16&&berths.length<2;i++){const p={x:rook.berth.x+Math.cos(i*Math.PI/8)*r,y:rook.berth.y+Math.sin(i*Math.PI/8)*r};if(!coastBlocked(profile,p,6)&&p.x>10&&p.y>10)berths.push({...p,heading:rook.berth.heading});}
 if(berths.length<2)throw Error('Rookgaard has no second safe boat berth.');
 return {profile,index:geometry.index,bytes:mainland.landBytes,geometry,cities,sites,berths,layout,serve:mainland.serve,privateMainland:true};
}
