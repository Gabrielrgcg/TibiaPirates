import {FishingCompetition} from '../src/competition.mjs';
import {makeCable} from '../src/cables.mjs';
import {localToWorld} from '../../naval/src/naval-core.mjs';

export function fullRigCompetition({cluster=false}={}){
const teams=['azure','coral','fleet-2','fleet-3','fleet-4'];
const w=new FishingCompetition({forcePrototype:true,teams,crewSize:5});for(const a of [...w.crew])w.join(a.id,{team:a.team,role:a.role});w.start();
const ordinary=w.creatures.filter(c=>!c.mythic),towTargets=ordinary.filter(c=>c.length>5).slice(0,15),controlTargets=ordinary.filter(c=>!towTargets.includes(c)).slice(0,10);
if(towTargets.length!==15||controlTargets.length!==10)throw Error('Runtime roster cannot fill the requested rigs.');
for(const [index,s] of w.ships.entries()){if(cluster){s.x=400;s.y=256+[0,12,-12,24,-24][index];s.heading=0;}
 w.sternNets.deploy(s);
 const cleats=s.netStations.filter(o=>o.kind==='fishing-cleat'),targets=[];
 for(let i=0;i<2;i++){const c=controlTargets.shift(),p=localToWorld(s,{x:12+i*8,y:0});Object.assign(c,p,{z:-2,stamina:50,claimedBy:s.team});targets.push(c);}
 for(let i=0;i<6;i++){const c=targets[i<4?0:1],o=cleats[i],t=makeCable('bench-control-'+s.id+'-'+i,s,c,{x:o.x,y:o.y,z:o.z+.2},c,i<4?'rope':'chain',o.id);t.length+=2;w.cables.push(t);}
 for(let i=0;i<3;i++){const c=towTargets.shift(),p=localToWorld(s,{x:-18-i*5,y:i*5});Object.assign(c,p,{z:-1,stamina:0,claimedBy:s.team,state:'secured'});for(let side=0;side<2;side++){const t=makeCable('bench-tow-'+s.id+'-'+i+'-'+side,s,c,{x:-5,y:side?1:-1,z:0},c,'reinforced-chain',null);Object.assign(t,{tow:true,netPower:3000,length:t.length+1,slot:i});w.cables.push(t);}}
}
return w;
}
