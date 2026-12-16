import {LAND_SURFACE_FLOOR as floor} from '../naval/src/land-surfaces.mjs';

export const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const bearing=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
export const offset=(p,d,angle)=>({x:p.x+Math.cos(angle)*d,y:p.y+Math.sin(angle)*d});
const atSea=(w,p)=>({...p,z:w.environment.effects.seaLevel,floor});

export function clearWater(w,p,radius){
 if(p.x<10+radius||p.y<10+radius||p.x>w.map.width-10-radius||p.y>w.map.height-10-radius)return false;
 const sea=atSea(w,p);
 if(w.safePoint(sea)||w.coast.blocked(p,radius))return false;
 const support=w.land.support(sea,{rise:2,drop:1});
 return support?.floor!==floor&&w.land.clearance({...sea,z:sea.z-.6});
}

export function waterRoute(w,from,to,radius){
 const length=distance(from,to),angle=bearing(from,to),steps=Math.max(1,Math.ceil(length/1.5));
 for(let i=1;i<=steps;i++)if(!clearWater(w,offset(from,length*i/steps,angle),radius))return false;
 return !w.land.ray(atSea(w,from),atSea(w,to));
}

export function approachPoint(w,target,range,radius){
 const first=w.random()*Math.PI*2;
 for(let i=0;i<12;i++){
  const angle=first+i*Math.PI/6,point=offset(target,range,angle);
  if(!clearWater(w,point,radius)||w.ships.some(s=>distance(s,point)<8)||w.crew.some(a=>distance(w.point(a),point)<range*.6))continue;
  if(waterRoute(w,point,target,radius))return {...point,heading:bearing(point,target)};
 }
 return null;
}

function bank(w,p){
 const q=atSea(w,p),s=w.land.support(q,{rise:1.6,drop:.15});
 if(s?.floor!==floor||s.z<q.z-.05||w.safePoint({...q,z:s.z}))return null;
 const ground={...q,z:s.z};
 return w.land.clearance(ground)?ground:null;
}

// A mooring includes a clear water approach, a short deck-to-bank crossing and
// walkable ground inland. Reject cliffs, walls and channels too narrow for the hull.
export function* landingSearch(w,ship){
 const origin={x:ship.x,y:ship.y,heading:ship.heading};
 for(let i=0;i<16;i++){
  const angle=origin.heading+i*Math.PI/8;
  for(let r=5;r<=50;r+=2){
   yield;
   const shore=bank(w,offset(origin,r,angle));
   if(!shore)continue;
   const berth=offset(shore,-5,angle),inland=bank(w,offset(shore,4,angle));
   if(inland&&waterRoute(w,ship,berth,3)&&!w.ships.some(s=>s!==ship&&distance(s,berth)<8)
     &&!w.land.ray({...berth,z:1.35},{...shore,z:shore.z+.65})
     &&walkLine(w,shore,inland)&&walkLine(w,inland,shore)){
    const lanes=[-1,1].map(side=>{
     const entry=bank(w,offset(shore,1,angle+side*Math.PI/2)),end=bank(w,offset(inland,1,angle+side*Math.PI/2));
     return entry&&end&&walkLine(w,entry,end)&&walkLine(w,end,entry)&&!w.land.ray({...berth,z:1.35},{...entry,z:entry.z+.65})?{shore:entry,inland:end}:{shore,inland};
    });
    return {berth,shore,inland,angle,lanes};
   }
   break;
  }
 }
 return null;
}

function walkLine(w,start,goal){
 const length=distance(start,goal);
 if(length<.1)return true;
 const dir={x:(goal.x-start.x)/length,y:(goal.y-start.y)/length};
 let p=start;
 for(let n=0;n<Math.ceil(length/.4);n++){
  const move=w.land.move(p,dir,1,Math.min(.4,distance(p,goal)));
  if(!move.support||move.loading||w.safePoint(move.point)||distance(move.point,goal)>=distance(p,goal)-.01)return false;
  p=move.point;
 }
 return distance(p,goal)<.2;
}
