const EPS=1e-8,SKIN=.0001,CELL=2;
const live=b=>!b.entity?.dead&&!b.entity?.water&&!(b.entity?.hp<=0);

// Coincident centres have no geometric normal. Both bodies must agree on
// opposite directions, including when several players reconnect on one tile.
export function coincidentNormal(a,b){
 const first=a<b,ids=first?[a,b]:[b,a];
 let hash=2166136261;
 for(const id of ids)for(const char of String(id))hash=Math.imul(hash^char.charCodeAt(0),16777619);
 const angle=(hash>>>0)*(2*Math.PI/4294967296),sign=first?1:-1;
 return {x:sign*Math.cos(angle),y:sign*Math.sin(angle)};
}

export function sweepBody(body,other,start,end){
 const dx=end.x-start.x,dy=end.y-start.y,ox=start.x-other.point.x,oy=start.y-other.point.y,r=body.radius+other.radius;
 const speed=dx*dx+dy*dy;if(speed<EPS)return null;
 const along=ox*dx+oy*dy,c=ox*ox+oy*oy-r*r,disc=along*along-speed*c;
 if(disc<0)return null;
 const t=c<=EPS?0:(-along-Math.sqrt(disc))/speed;if(t<0||t>1)return null;
 const z=start.z+(end.z-start.z)*t;if(z+body.height<=other.point.z+EPS||z>=other.point.z+other.height-EPS)return null;
 const x=ox+dx*t,y=oy+dy*t,length=Math.hypot(x,y),normal=length>EPS?{x:x/length,y:y/length}:coincidentNormal(body.id,other.id);
 if(dx*normal.x+dy*normal.y>=-EPS)return null;
 return {t,normal,body:other,overlapping:c < -2*r*SKIN};
}

/** Bodies occupy one centre cell; queries expand by the largest indexed radius. */
export class BodyIndex{
 constructor(){this.cells=new Map();this.bodies=new Map();this.radius=0;this.checks=0;}
 clear(){this.cells.clear();this.bodies.clear();this.radius=0;this.checks=0;}
 set(body){
  const key=Math.floor(body.point.x/CELL)+':'+Math.floor(body.point.y/CELL),old=this.bodies.get(body.id);
  if(old?.cell!==key){if(old)this.remove(body.id);if(!this.cells.has(key))this.cells.set(key,new Map());}
  this.cells.get(key).set(body.id,body);
  body.cell=key;this.bodies.set(body.id,body);this.radius=Math.max(this.radius,body.radius);
 }
 remove(id){const b=this.bodies.get(id);if(b){const cell=this.cells.get(b.cell);cell.delete(id);if(!cell.size)this.cells.delete(b.cell);this.bodies.delete(id);}}
 query(start,end,radius){
  const pad=radius+this.radius,result=[];
  for(let x=Math.floor((Math.min(start.x,end.x)-pad)/CELL);x<=Math.floor((Math.max(start.x,end.x)+pad)/CELL);x++)for(let y=Math.floor((Math.min(start.y,end.y)-pad)/CELL);y<=Math.floor((Math.max(start.y,end.y)+pad)/CELL);y++)for(const b of this.cells.get(x+':'+y)?.values()??[])result.push(b);
  return result;
 }
 first(body,start,end,ignore){
  let first=null;
  for(const other of this.query(start,end,body.radius)){
   if(other===body||ignore?.has(other.id)||!live(other))continue;
   if(body.floor!=null&&other.floor!=null&&body.floor!==other.floor)continue;
   this.checks++;
   const hit=sweepBody(body,other,start,end);if(hit&&(!first||hit.t<first.t-EPS||Math.abs(hit.t-first.t)<=EPS&&other.id<first.body.id))first=hit;
  }
  return first;
 }
}

/** The server supplies terrain constraints/commits; prediction uses read-only blockers. */
export class BodyMover{
 constructor(index,{constrain=(_b,_from,to)=>to,commit=(b,p)=>{b.point=p;},push=true}={}){Object.assign(this,{index,constrain,commit,push});this.pushes=0;}
 move(body,start,end,{validated=false,ancestors=new Set(),push=this.push}={}){
  let point={...start},target={...end};const stack=new Set(ancestors);stack.add(body.id);
  for(let pass=0;pass<4;pass++){
   if(!validated)target=this.constrain(body,point,target);validated=false;
   let hit=this.index.first(body,point,target,stack);
   if(!hit){point=target;break;}
   const other=hit.body,dx=target.x-point.x,dy=target.y-point.y,amount=Math.max(0,-(dx*hit.normal.x+dy*hit.normal.y)*(1-hit.t));
   if(push&&!hit.overlapping&&this.pushes<128&&!other.fixed&&other.budget>EPS&&stack.size<8&&amount>EPS){
    this.pushes++;
    const before={...other.point},length=Math.min(amount,other.budget);
    this.move(other,before,{...before,x:before.x-hit.normal.x*length,y:before.y-hit.normal.y*length},{ancestors:stack});
    other.budget=Math.max(0,other.budget-Math.hypot(other.point.x-before.x,other.point.y-before.y));
    hit=this.index.first(body,point,target,stack);if(!hit){point=target;break;}
   }
   const delta={x:target.x-point.x,y:target.y-point.y,z:target.z-point.z},normal=hit.normal;
   point={x:point.x+delta.x*hit.t+normal.x*SKIN,y:point.y+delta.y*hit.t+normal.y*SKIN,z:point.z+delta.z*hit.t};
   const into=Math.min(0,delta.x*normal.x+delta.y*normal.y),remaining=1-hit.t;
   target={x:point.x+(delta.x-into*normal.x)*remaining,y:point.y+(delta.y-into*normal.y)*remaining,z:point.z+delta.z*remaining};
  }
  this.commit(body,point);body.point=point;this.index.set(body);return point;
 }
}
