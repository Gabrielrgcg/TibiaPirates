import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {bountyHull,SHIP_DESIGNS} from '../src/bounty-ships.mjs';
import {makeShip,shipObjects} from '../src/naval-core.mjs';
import {walkable,planDeckPath} from '../src/navigation.mjs';
import {clearance,footprint} from '../src/deck-collision.mjs';

// Offline authoring: runtime only loads the verified local standing coordinates.
const all=[];
for(let index=0;index<6;index++){
 const ship=makeShip('coral',false,{layout:bountyHull(index)}),objects=shipObjects(ship),operational=objects.filter(o=>o.kind!=='decoration'),design=SHIP_DESIGNS[index];
 const points=[];
 for(let x=-design.length/2;x<=design.length/2;x+=.25)for(let y=-design.beam/2;y<=design.beam/2;y+=.25){const p={x,y};if(walkable(p,objects,ship)&&objects.every(o=>clearance(p,o)>=.025))points.push(p);}
 const choices=new Map(operational.map(o=>{
  const p=footprint(o),distance=q=>Math.hypot(q.x-p.x,q.y-p.y);
  return [o.id,points.filter(q=>distance(q)<=1.2).sort((a,b)=>distance(a)-distance(b)||Math.abs(a.y)-Math.abs(b.y)||a.x-b.x||a.y-b.y)];
 }));
 let selected,bestMissing=[];
 for(const start of choices.get('helm')){
  const candidate={helm:start};let valid=true;
  for(const object of operational){
   if(object.id==='helm')continue;
   const point=choices.get(object.id).find(p=>Math.hypot(p.x-start.x,p.y-start.y)<.01||planDeckPath(start,p,objects,ship).length);
   if(!point){valid=false;break;}candidate[object.id]=point;
  }
  if(valid){selected=candidate;break;}else if(Object.keys(candidate).length>bestMissing.length)bestMissing=Object.keys(candidate);
 }
 if(!selected)throw Error(`No connected operating layout for boss ${index+1}; reached ${bestMissing.join(',')}; choices ${JSON.stringify([...choices].map(([id,p])=>[id,p.length]))}`);
 for(const o of operational)if(o.id.startsWith('oar-'))delete selected[o.id];
 all.push(selected);console.log('authored boss',index+1,JSON.stringify(selected));
}
await writeFile(resolve(process.argv[2]??'build/pirates-compact-boss/stands.json'),JSON.stringify(all,null,2)+'\n');
