import {constructionDeck,DECK_LEVELS} from './ship-construction.mjs';
import {deckCellContains,deckHoleAt} from './deck-geometry.mjs';
import {layoutDeckIndex} from './ship-classes.mjs';
import {isSailModel} from './sail-rigging.mjs';

function roofAt(ship,p){
 if(deckHoleAt({...p,z:DECK_LEVELS[1]},ship))return false;
 return layoutDeckIndex(ship).buckets.get(`${Math.floor(p.x)}:${Math.floor(p.y)}`)?.some(d=>d.deck===1&&deckCellContains(p,d))??false;
}
function feetOnShip(ship,actor){
 const p=actor?.flight??actor?.krakenMotion??(actor?.terrainSupport?actor.worldPosition:null);
 if(p){const x=p.x-ship.x,y=p.y-ship.y,c=Math.cos(ship.heading??0),s=Math.sin(ship.heading??0);return {x:x*c+y*s,y:-x*s+y*c,z:p.z-(ship.heave??0)};}
 if(actor?.supportShipId)return actor.supportShipId===ship.id?actor.supportLocal:null;
 return actor?.local;
}
export function constructionCutaway(ship,viewer){
 const aboard=viewer?.supportShipId?viewer.supportShipId===ship.id:viewer?.team===ship.team;
 const feet=feetOnShip(ship,viewer);
 return Boolean(constructionDeck(ship)&&aboard&&!viewer.water&&!viewer.terrainSupport&&feet&&(feet.z??DECK_LEVELS[0])+(viewer.lift??0)<DECK_LEVELS[1]-.3);
}
export function constructionPieceVisible(piece,ship,viewer,view={x:1,y:-1}){
 if(!constructionDeck(ship))return true;
 if(constructionCutaway(ship,viewer)){
  if(piece.deck===1||piece.z>=DECK_LEVELS[1]-.2)return false;
  if(piece.side){
   const x=piece.side==='stern'?-1:0,y=piece.side==='port'?-1:piece.side==='starboard'?1:0,c=Math.cos(ship.heading??0),s=Math.sin(ship.heading??0);
   if((x*c-y*s)*view.x+(x*s+y*c)*view.y>0)return false;
  }
 }else if(piece.kind!=='deck'&&(!piece.structural||piece.kind==='construction-deck-post')&&!['rudder','construction-rudder-large'].includes(piece.kind)&&!isSailModel(piece.kind)&&piece.z<DECK_LEVELS[1]-.3&&roofAt(ship,piece))return false;
 return true;
}
export function constructionCrewVisible(actor,ship,viewer){
 const feet=feetOnShip(ship,actor);
 return !constructionDeck(ship)||actor.water||actor.krakenMotion||!feet||constructionCutaway(ship,viewer)||(feet.z??DECK_LEVELS[0])+(actor.lift??0)>=DECK_LEVELS[1]-.3||!roofAt(ship,feet);
}
/** Upper floors cover the lower hull; their rails and occupied equipment stay above the floor. */
export function shipEntityLayer(ship,z){return constructionDeck(ship)&&z<DECK_LEVELS[1]-.2?-.75:0;}
export function shipPieceUpperSlice(piece,ship,model){
 return isSailModel(piece.model??piece.kind)&&shipEntityLayer(ship,piece.z??.85)<0?(DECK_LEVELS[1]-(piece.z??.85))*32/(model?.options.scale??1):null;
}
export function constructionPointVisible(point,ship,viewer){
 if(!constructionDeck(ship)||constructionCutaway(ship,viewer))return true;
 const dz=DECK_LEVELS[1]+(ship.heave??0)-point.z;if(dz<=0)return true;
 const x=point.x+dz*.5-ship.x,y=point.y-dz*.5-ship.y,c=Math.cos(ship.heading??0),s=Math.sin(ship.heading??0);
 return !roofAt(ship,{x:x*c+y*s,y:-x*s+y*c});
}
export function shipPieceLayer(piece,ship){
 if(piece.kind==='deck')return piece.deck===1?-.5:piece.deck===undefined&&piece.z>.9?-1.5:-2;
 if(piece.structural)return piece.deck===1?-.25:-1;
 return shipEntityLayer(ship,piece.z??.85);
}
