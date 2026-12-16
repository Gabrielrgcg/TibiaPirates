import {addSkill} from './balance.mjs';
/** Native water identity is exported separately from the shared boat coastline. */
export class WorldFishing{
 constructor(world){this.world=world;this.sectors=new Map();for(const r of world.atlas.data.fishing??[])for(let x=Math.floor(r[0]/32);x<=Math.floor((r[0]+r[2]-1e-6)/32);x++){const key=x+':'+Math.floor(r[1]/32);if(!this.sectors.has(key))this.sectors.set(key,[]);this.sectors.get(key).push(r);}}
 cast(actor,c,now,selected=null){const w=this.world,p=w.point(actor);if(selected&&(!['x','y','z'].every(k=>Number.isFinite(selected[k]))||Math.hypot(p.x-selected.x,p.y-selected.y)>4||Math.abs(p.z-selected.z)>1.1))throw Error('Choose fishable water within reach on this floor.');if(!w.store.amount(c,2580))throw Error('You need a fishing rod.');if((c.fishUntil??0)>now)throw Error('Cast again after your line settles.');const candidates=[];
  for(let x=Math.floor((p.x-4)/32);x<=Math.floor((p.x+4)/32);x++)for(let y=Math.floor((p.y-4)/32);y<=Math.floor((p.y+4)/32);y++)for(const r of this.sectors.get(x+':'+y)??[]){const q={x:Math.max(r[0]+.5,Math.min(r[0]+r[2]-.5,Math.floor(p.x)+.5)),y:r[1]+.5,z:r[4]},d=Math.hypot(p.x-q.x,p.y-q.y);if(d<=4&&Math.abs(p.z-q.z)<1.1&&!w.land.ray({...p,z:p.z+1},{...q,z:q.z+1}))candidates.push({q,r,d});}
  const target=candidates.filter(t=>!selected||selected.x>=t.r[0]&&selected.x<t.r[0]+t.r[2]&&selected.y>=t.r[1]&&selected.y<t.r[1]+t.r[3]).sort((a,b)=>a.d-b.d)[0];if(!target)throw Error('Stand beside fishable water on this floor.');if(selected)target.q={x:Math.floor(selected.x)+.5,y:Math.floor(selected.y)+.5,z:target.r[4]};c.fishUntil=now+2;if(target.r[5]===493)return;
  const key='fishing:'+target.q.x+':'+target.q.y+':'+target.q.z;if((w.store.object(key)?.until??0)>now)throw Error('This fishing hole needs to replenish.');addSkill(c,'fishing');
  const chance=Math.min(Math.max(10+(c.skills.fishing.level-10)*.597,10),50);if(Math.floor(w.random()*100)+1>chance||!w.store.amount(c,3976))return;w.store.removeItem(c,3976);let type=2667;
  if(target.r[5]===7236){w.store.putObject('fishing',{id:key,until:now+300});const roll=Math.floor(w.random()*100)+1;type=roll===1?7158:roll<=4?2669:roll<=10?7159:2667;}w.store.addItem(c,type);
 }
}
