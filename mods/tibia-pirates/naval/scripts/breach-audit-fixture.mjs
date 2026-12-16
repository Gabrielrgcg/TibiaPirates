import {ShipWarsMatch,localToWorld} from '../src/simulation.mjs';
import {waterSplash} from '../src/water-splash.mjs';

/** Frozen physical state; legacy host crowns exercise refreshed-client compatibility too. */
export function breachAuditSnapshot(kind='leak'){
 const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),ship=world.ships[0],actor=world.join('breach-review',{team:ship.team});
 world.ships=[ship];world.crew=world.crew.filter(a=>a.team===ship.team);world.creatures=[];world.projectiles=[];world.effects=[];world.time=120;
 for(const [i,a]of world.crew.entries()){a.local={x:-3+(i%2)*1.1,y:(Math.floor(i/2)-1)*1.1};a.moving=false;a.stationId=null;}
 if(kind!=='intact'){
  ship.deckHoles=[{x:0,y:0,z:.85},{x:1,y:0,z:.85},{x:-1,y:0,z:.85},{x:0,y:1,z:.85},{x:0,y:-1,z:.85}].map(h=>({...h,progress:0,team:'crimson'}));ship.deckRevision=1;
  const compact=kind==='impact-new',count=kind==='impact'?5:compact?1:2;
  world.effects=Array.from({length:count},(_,i)=>{const hole=ship.deckHoles[i%5],p=localToWorld(ship,hole);return {id:'breach-'+i,...waterSplash({...p,z:0},{vz:-5},i+1,compact?.65:kind==='impact'?2.05:1.55),age:kind.startsWith('impact')?.15:.3,breachShipId:ship.id,...(compact?{style:'deck-breach',life:.55}:{})};});
 }
 const state=world.snapshot();state.id='breach-audit';state.audio={epoch:'breach-audit',sequence:0,events:[]};state.auditSelected=actor.id;return state;
}
