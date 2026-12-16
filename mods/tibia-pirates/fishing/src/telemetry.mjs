import {shipObjects} from '../../naval/src/naval-core.mjs';
import {shipClass} from '../../naval/src/ship-classes.mjs';
import {allWeapons} from '../../naval/src/weapon-profile.mjs';

const percent=(value,max=1)=>Math.round(Math.max(0,Math.min(1,max>0?value/max:0))*100);
const healthTone=value=>value<=25?'danger':value<=60?'warning':'good';
export function voyageTelemetry(state,seatId){
  const self=state.crew?.find(a=>a.id===seatId),ship=state.ships.find(s=>s.team===self?.team)??state.ships[0],objects=shipObjects(ship),crew=(state.crew??[]).filter(a=>a.team===ship.team);
  const equipment=objects.filter(o=>['helm','rigging','harpoon','cannon','mortar','anchor'].includes(o.kind)).map(object=>{
    const operator=crew.find(a=>a.stationId===object.id&&!a.dead);
    const row={id:object.id,label:object.label,value:operator?operator.name:'Available',tone:operator?'good':'muted',progress:null};
    if(object.kind==='helm'){row.label='Steering wheel';row.value=operator?'Manned':'Unmanned';}
    if(object.kind==='rigging'){
      const sail=ship.sails.find(s=>s.id===object.id),open=percent(sail?.deployment??0);
      row.label=object.id==='rigging-a'?'Aft sail':'Main sail';row.value=open?`${open}% deployed`:'Furled';row.progress=open;row.tone=open?'good':'muted';
    }
    if(['harpoon','cannon','mortar'].includes(object.kind)){
      const weapon=allWeapons(ship).find(w=>w.id===object.id),cable=state.cables?.find(c=>(!state.competition||c.shipId===ship.id)&&c.weaponId===object.id&&!c.tow);
      row.label=object.kind==='harpoon'?(object.side==='port'?'Port harpoon':'Starboard harpoon'):object.label;
      if(cable){const load=percent(cable.tension,cable.breakingForce);row.value=`Line load · ${load}%`;row.progress=load;row.tone=load>=90?'danger':load>=70?'warning':'good';}
      else{row.progress=weapon?.loaded?100:percent(weapon?.reloadProgress??0);row.value=weapon?.loaded?'Ready':weapon?.reloading?`Reloading · ${row.progress}%`:'Needs reload';row.tone=weapon?.loaded?'good':'warning';}
    }
    if(object.kind==='anchor'){
      const anchor=state.anchors?.find(a=>a.shipId===ship.id&&a.partId===object.id);
      row.label=object.y<0?'Port anchor':'Starboard anchor';
      row.value=({falling:'Lowering',holding:'Holding',raising:'Retrieving',broken:'Line broken'})[anchor?.phase]??'Stowed';
      row.tone=anchor?.phase==='broken'?'danger':anchor?'warning':'muted';
    }
    return row;
  });
  return {
    supplies:Math.floor(ship.supplies),suppliesTone:ship.supplies<=0?'danger':ship.supplies<=25?'warning':'good',
    name:ship.name,className:shipClass(ship).name,speed:Math.hypot(ship.vx??0,ship.vy??0),
    bearing:Math.round(((90-ship.heading*180/Math.PI)%360+360)%360)%360,
    hp:Math.ceil(ship.hp),maxHp:ship.maxHp,hull:percent(ship.hp,ship.maxHp),hullTone:healthTone(percent(ship.hp,ship.maxHp)),
    equipment,crew:crew.map(actor=>{
      const station=objects.find(o=>o.id===actor.stationId),job=state.orders?.[actor.id]?.job;
      const status=actor.krakenMotion?actor.krakenMotion.kind==='carried'?'Carried by Kraken':actor.krakenMotion.bounces?'Skipping across water':'Thrown by Kraken':actor.dead?'Recovering':actor.water?'Overboard':station?.label??(actor.moving?'Walking on deck':actor.bot&&job&&job!=='idle'?`Assigned: ${job}`:'On deck');
      const health=percent(actor.hp,actor.maxHp);
      return {id:actor.id,name:actor.name,self:actor.id===seatId,bot:actor.bot,hp:Math.ceil(actor.hp),maxHp:actor.maxHp,health,tone:healthTone(health),status};
    }),
  };
}
