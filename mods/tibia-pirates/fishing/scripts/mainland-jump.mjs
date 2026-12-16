import {bindLandMap} from '../../naval/src/land-world.mjs';
import {validateCoastalMap} from '../src/coastal-map.mjs';

/** Trusted local preview command; city coordinates never come from the client. */
export function mainlandJump(room,session,body,cities){
 if(body.action!=='mainland-jump')return false;
 const w=room.match,s=w.ships[0],city=cities.find(c=>c.id===body.cityId),a=w.crew.find(a=>a.playerId===session.identity);
 if(room.captain!==session.identity||w.phase!=='live'||!a||a.dead||a.water||a.flight||a.krakenGrab||a.terrainSupport||s.phase!=='sailing')throw Error('Only the living onboard captain can move the test boat.');
 if(!city)throw Error('Choose a mainland city.');
 if(s.sternNet?.phase==='deployed')throw Error('Stow the stern net before moving the test boat.');
 if(room.lastMainlandJump!==undefined&&w.time-room.lastMainlandJump<2)throw Error('Wait two seconds between boat jumps.');
 if(w.cables.length||w.cargo.length||w.crew.some(a=>a.water||a.flight||a.krakenGrab||a.terrainSupport)||w.creatures.some(c=>['hooked','secured','cargo'].includes(c.state))||w.projectiles.length)throw Error('Finish or release the active catch and bring everyone onboard before jumping.');
 const port={id:city.id,name:city.name+' offshore',...city.berth,heading:0,radius:20},profile=validateCoastalMap({...w.coast.profile,ports:[port]});
 w.coast.profile=profile;w.coast.port=profile.ports[0];w.map={...w.map,coast:profile};bindLandMap(w);
 Object.assign(s,{x:port.x,y:port.y,heading:0,vx:0,vy:0,turnRate:0});
 Object.assign(s.extraction,{x:port.x,y:port.y,name:port.name,portId:port.id,left:false,ready:0,status:'sailing'});
 room.lastMainlandJump=w.time;return true;
}
