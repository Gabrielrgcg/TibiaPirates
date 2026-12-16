const floor=7;
export const reefCrab={
 id:'scarlet-reef-crab',name:'Scarlet Reef Crab',looktype:112,hostile:false,race:'blood',
 hp:55,experience:30,armor:8,defense:8,corpse:6039,
 loot:[{type:2148,chance:80000,max:10},{type:11189,chance:20000,max:1},{type:2667,chance:20000,max:1}],
 attacks:[],defenses:[]
};

export function shallowShore(support,sea){
 return Boolean(support?.shore&&support.floor===floor&&sea-support.z>=.18&&sea-support.z<=.95);
}

export function reefCrabFooting(land,p,sea){
 const support=land.support({x:p.x,y:p.y,z:sea,floor},{rise:1.5,drop:.95});
 if(!shallowShore(support,sea))return null;
 const point={x:p.x,y:p.y,z:support.z,floor};
 return land.clearance(point,.38)?point:null;
}

function* surveyBank(land,key,sea){
 const banks=land.geometry.get(key)?.banks;
 if(!banks?.length)return null;
 // Sample authored bank facets and their immediate water-side neighbours.
 const stride=Math.max(1,Math.ceil(banks.length/12));
 for(let i=0;i<banks.length;i+=stride){
  if(banks.metadata[i*2]!==floor)continue;
  const [x,y,w,h]=banks.bounds(i);
  for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]){
   const point=reefCrabFooting(land,{x:x+w/2+dx,y:y+h/2+dy},sea);
   if(point)return {...point,id:'reef-crab:'+key,type:reefCrab.id,respawn:90};
   yield;
  }
 }
 return null;
}

export function reefCrabSpawn(land,key,sea){
 const survey=surveyBank(land,key,sea);
 let probe;
 do{probe=survey.next();}while(!probe.done);
 return probe.value;
}

export class ReefCrabHabitat{
 constructor(){this.sites=new Map();}
 prepare(world,key,work){
  const {land}=world,geometry=land.geometry;
  if(!geometry.oceanProfile||!geometry.descriptors.has(key))return null;
  const placements=geometry.currentPlacements(),sea=world.environment.effects.seaLevel;
  if(this.geometry!==geometry||this.placements!==placements||this.sea!==sea){
   this.sites=new Map();Object.assign(this,{geometry,placements,sea});
  }
  if(this.sites.has(key))return this.sites.get(key);
  if(work){
   if(work.sites!==this.sites){work.sites=this.sites;work.survey=surveyBank(land,key,sea);}
   for(let i=0;i<4;i++){
    const probe=work.survey.next();
    if(probe.done){this.sites.set(key,probe.value);return probe.value;}
   }
   return undefined;
  }
  this.sites.set(key,reefCrabSpawn(land,key,sea));
  return this.sites.get(key);
 }
 nearby(world,p,needed){
  if(!world.land.geometry.oceanProfile)return;
  for(let x=Math.floor((p.x-16)/32);x<=Math.floor((p.x+16)/32);x++){
   for(let y=Math.floor((p.y-16)/32);y<=Math.floor((p.y+16)/32);y++){
    const site=this.prepare(world,x+':'+y);
    if(site&&Math.hypot(p.x-site.x,p.y-site.y)<40)needed.set(site.id,site);
   }
  }
 }
}

export function scuttle(world,m,dt){
 m.moving=false;
 if(world.time<(m.restUntil??0))return;
 if(!(world.time<m.walkUntil)){
  m.heading=Math.hypot(m.x-m.spawn.x,m.y-m.spawn.y)>2?Math.atan2(m.spawn.y-m.y,m.spawn.x-m.x):world.random()*Math.PI*2;
  m.walkUntil=world.time+1.5;
 }
 const next=reefCrabFooting(world.land,{x:m.x+Math.cos(m.heading)*dt*.8,y:m.y+Math.sin(m.heading)*dt*.8},world.environment.effects.seaLevel);
 if(next&&Math.abs(next.z-m.z)<=.24&&!world.land.ray({...m,z:m.z+.2},{...next,z:next.z+.2})){
  const start={x:m.x,y:m.y,z:m.z};
  world.bodies.resolve(m,start,next);
  m.moving=Math.hypot(m.x-start.x,m.y-start.y)>.01;
 }
 if(!m.moving||world.time+dt>=m.walkUntil){m.restUntil=world.time+2+world.random()*2;m.walkUntil=0;}
}
