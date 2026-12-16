export const GESTURE=Object.freeze({distance:300,seconds:.75,maxSamples:64,points:32,minDistance:24,envelope:6});
export function normalizeStroke(raw){
 let points=Array.isArray(raw)?raw.slice(0,GESTURE.maxSamples).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>({x:Math.max(-600,Math.min(600,p.x)),y:Math.max(-600,Math.min(600,p.y))})):[];
 const distances=[0];for(let i=1;i<points.length;i++)distances.push(distances.at(-1)+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));
 if((distances.at(-1)??0)<GESTURE.minDistance){points=Array.from({length:GESTURE.points},(_,i)=>({x:(i/(GESTURE.points-1)-.5)*GESTURE.envelope,y:Math.sin(i/(GESTURE.points-1)*Math.PI)*2}));return points;}
 const total=Math.min(GESTURE.distance,distances.at(-1)),sample=[];
 let j=1;for(let i=0;i<GESTURE.points;i++){const d=total*i/(GESTURE.points-1);while(j<points.length-1&&distances[j]<d)j++;const t=(d-distances[j-1])/(distances[j]-distances[j-1]||1);sample.push({x:points[j-1].x+(points[j].x-points[j-1].x)*t,y:points[j-1].y+(points[j].y-points[j-1].y)*t});}
 const xs=sample.map(p=>p.x),ys=sample.map(p=>p.y),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2,scale=GESTURE.envelope/Math.max(1,Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
 return sample.map(p=>({x:(p.x-cx)*scale,y:-(p.y-cy)*scale}));
}
/** CSS-pixel deltas work with both pointer lock and ordinary pointer events. */
export class SlashGesture{
 constructor(){this.active=null;}
 start(aim,now=performance.now()){this.active={aim:{...aim},at:now,points:[{x:0,y:0}],distance:0};}
 move(dx,dy){const g=this.active;if(!g||!Number.isFinite(dx)||!Number.isFinite(dy))return;const d=Math.hypot(dx,dy),scale=Math.min(1,(GESTURE.distance-g.distance)/(d||1)),last=g.points.at(-1);g.distance+=d*scale;const p={x:last.x+dx*scale,y:last.y+dy*scale};if(g.points.length<GESTURE.maxSamples)g.points.push(p);else g.points[GESTURE.maxSamples-1]=p;}
 finish(now=performance.now()){const g=this.active;if(!g||g.distance<GESTURE.distance&&now-g.at<GESTURE.seconds*1000)return null;this.active=null;return {aim:g.aim,points:g.points};}
 cancel(){this.active=null;}
}
