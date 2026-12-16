import {rectangularHull,validateBlueprint} from './blueprint.mjs';
import {fittingItem} from './ship-classes.mjs';
import {deckContains} from './deck-geometry.mjs';
import {footprintOutline} from './deck-collision.mjs';
import {pointedHull} from './pointed-hull.mjs';
import {SHIP_LIMITS,DECK_MODES,constructionHull,constructionArea,areaExpansionCost,sailTierAllowed} from './ship-construction.mjs';
export {pointedHull} from './pointed-hull.mjs';

export const SHIPYARD_SHOP=Object.freeze({
 cannon:{label:'Cannon',model:'cannon-small',price:2500,limit:6},
 harpoon:{label:'Harpoon',model:'harpoon-small',price:2500,limit:2},
 sail:{label:'Sail',model:'lateen-short',price:2500,limit:2},
 mortar:{label:'Heavy Mortar',model:'pirate-heavy-mortar',price:2500,limit:1},
});
export const TILE_PRICE=100,CHAIN_PRICE=1000;
export const SHIPYARD_SAIL_MODELS=Object.freeze(['lateen-short','mast-short-open','lateen-tall','mast-tall-open','construction-lateen-caravel-open','construction-square-caravel-open','construction-lateen-large-open','construction-square-large-open']);
export function starterBoat(width=5){
 if(![3,5].includes(width))throw Error('Choose a starting hull width of 3 or 5.');
 const part=(id,kind,model,x,y,rotation=0)=>({id,kind,model,placement:{x,y,rotation}});
 return {version:3,length:7,width,growthBaseArea:width===3?19:29,items:[
  part('helm','helm','boat-steering-wheel',-2,0),part('rudder','rudder','rudder',-3,0),
  part('rigging','sail','lateen-short',.5,0),part('anchor-port','anchor','anchor-rope',-2,-(width/2-.75),-90),
  part('port-0','cannon','cannon-small',.5,-(width/2-.75),-90),part('starboard-0','cannon','cannon-small',.5,width/2-.75,90),
 ]};
}
export function boatLayout(boat){
 const mode=boat.deckMode??'open',built=boat.version===3&&mode!=='open'?constructionHull(boat.length,boat.width,mode):null;
 return {version:2,classId:'custom',structures:built?structuredClone(built.structures):boat.version===3?pointedHull(boat.length,boat.width):rectangularHull(boat.length,boat.width),...(built?{construction:structuredClone(built.construction)}:{}),fittings:boat.items.filter(i=>i.placement).map(i=>({id:i.id,model:i.model,...i.placement}))};
}
export function convertBoat(source){
 const boat=structuredClone(source);boat.version=3;if(boat.width%2===0)boat.width++;
 // Preserve owned instances; only installations without deck support move into storage.
 const ship={classId:'custom',layout:boatLayout(boat)};
 for(const item of boat.items)if(item.placement){
  const f={...item.placement,kind:fittingItem(item.model).kind,footprintSize:fittingItem(item.model).footprint};
  if(footprintOutline(f).every(p=>deckContains(p,ship)))continue;
  if(SHIPYARD_SHOP[item.kind]&&item.id!=='rigging'){item.placement=null;continue;}
  let found=null;
  for(let x=-(boat.length-1)/2;x<=(boat.length-1)/2&&!found;x+=.25)for(let y=-(boat.width-1)/2;y<=(boat.width-1)/2&&!found;y+=.25){
   if(footprintOutline({...f,x,y}).every(p=>deckContains(p,ship)))found={x,y,rotation:item.placement.rotation};
  }
  if(found)item.placement=found;
 }
 return boat;
}
export function checkBoat(boat,{draft=false,unarmed=false}={}){
 if(!Number.isInteger(boat?.length)||boat.length<7||boat.length>SHIP_LIMITS.length||!Number.isInteger(boat.width)||boat.width<3||boat.width>SHIP_LIMITS.width||boat.width%2!==1||!DECK_MODES.includes(boat.deckMode??'open'))return {ok:false,ready:false,error:'Use hull lengths 7–29 and odd widths 3–11.'};
 if((boat.deckMode??'open')!=='open'&&(boat.length<11||boat.width<5))return {ok:false,ready:false,error:'Upper decks require at least an 11 × 5 m hull.'};
 const layout=boatLayout(boat),ship={classId:'custom',layout};
 for(const f of layout.fittings){
  const item=fittingItem(f.model);if(item?.kind==='rudder'&&f.deck===1)return {ok:false,ready:false,error:'Rudders stay mounted at the waterline.'};
  if(!item||!sailTierAllowed(boat,item.tier??1)||f.deck!==undefined&&(![0,1].includes(f.deck)||f.deck===1&&!layout.construction))return {ok:false,ready:false,error:'This model or deck requires a larger, supported hull.'};
  if(!footprintOutline({...f,kind:item.kind,footprintSize:item.footprint}).every(p=>deckContains({...p,deck:f.deck??0},ship)))return {ok:true,ready:false,layout,reason:`${equipmentLabel(f)} needs supporting deck.`};
 }
 return validateBlueprint(layout,boat.items.map(i=>i.model),{generatedDimensions:boat,requireBroadsides:false,requireArmament:!unarmed,...(draft?{requireStations:['rudder']}:{})});
}
export function boatStats(boat){
 const deck=boatLayout(boat).structures.filter(p=>p.kind==='deck'),area=deck.reduce((n,p)=>n+(p.area??1),0),waterline=deck.filter(p=>!p.deck).reduce((n,p)=>n+(p.area??1),0);
 return {maxHp:Math.round(1200*(waterline/35)),mass:110*(area/35),sailArea:boat.items.filter(i=>i.kind==='sail'&&i.placement).reduce((n,i)=>n+(fittingItem(i.model)?.sailArea??4),0)};
}
export function expandBoat(source,axis){
 if(!['length','width'].includes(axis))throw Error('Choose length or width.');
 if(source[axis]>=SHIP_LIMITS[axis])throw Error('Hull dimension limit reached.');
 const boat=structuredClone(source);boat[axis]+=axis==='width'?2:1;
 const cost=areaExpansionCost(constructionArea(source.length,source.width,source.deckMode??'open'),constructionArea(boat.length,boat.width,boat.deckMode??'open'),source.growthBaseArea??29);
 // Length grows forward; symmetric width growth preserves the centerline and every fitting.
 if(axis==='length')for(const item of boat.items)if(item.placement)item.placement.x-=.5;
 return {boat,cost};
}
export function editBoat(source,command,newId){
 let boat=structuredClone(source),cost=0;
 if(command.action==='expand')return expandBoat(boat,command.axis);
 if(command.action==='deck'){
  const mode=command.mode,current=boat.deckMode??'open';
  if(!DECK_MODES.includes(mode)||DECK_MODES.indexOf(mode)<DECK_MODES.indexOf(current))throw Error('Choose a larger supported deck layout.');
  const before=constructionArea(boat.length,boat.width,current),after=constructionArea(boat.length,boat.width,mode);
  boat.deckMode=mode;cost=areaExpansionCost(before,after,boat.growthBaseArea??29);
  const checked=checkBoat(boat,{draft:true});if(!checked.ok||!checked.ready)throw Error(checked.error??checked.reason);
  return {boat,cost};
 }
 if(command.action==='buy'){
  const product=Object.hasOwn(SHIPYARD_SHOP,command.kind)?SHIPYARD_SHOP[command.kind]:null;if(!product)throw Error('Unknown equipment.');
  if(boat.items.filter(i=>i.kind===command.kind).length>=product.limit)throw Error('Equipment limit reached.');
  boat.items.push({id:newId,kind:command.kind,model:product.model,placement:null});cost=product.price;
 }else{
  const item=boat.items.find(i=>i.id===command.itemId);if(!item)throw Error('Choose an owned equipment instance.');
  if(command.action==='model'){
   const model=fittingItem(command.model);
   if(item.kind!=='sail'||!SHIPYARD_SAIL_MODELS.includes(command.model)||!sailTierAllowed(boat,model?.tier??1))throw Error('Choose a sail supported by this hull size.');
   const owned=new Set([item.model,...(item.ownedModels??[])]);cost=owned.has(command.model)?0:SHIPYARD_SHOP.sail.price;
   owned.add(command.model);item.ownedModels=[...owned];item.model=command.model;
   const checked=checkBoat(boat,{draft:true});if(!checked.ok||!checked.ready)throw Error(checked.error??checked.reason);
  }else if(command.action==='chain'){
   if(item.kind!=='harpoon')throw Error('Only harpoons accept chains.');
   if(item.chain)throw Error('This harpoon already has a chain.');item.chain=true;cost=CHAIN_PRICE;
  }else if(command.action==='store'){
   if(!canStoreEquipment(item))throw Error('Keep the rudder and anchor equipment installed.');
   item.placement=null;
  }else if(command.action==='place'){
   const p=command.placement;
   if(!p||Object.keys(p).some(k=>!['x','y','rotation','deck'].includes(k))||![p.x,p.y,p.rotation].every(Number.isFinite)||p.x*4%1||p.y*4%1||p.rotation%15||p.deck!==undefined&&![0,1].includes(p.deck))throw Error('Use quarter-tile positions, a valid deck and 15 degree rotations.');
   item.placement={x:p.x,y:p.y,rotation:((p.rotation%360)+360)%360,...(p.deck===undefined?{}:{deck:p.deck})};
   const checked=checkBoat(boat,{draft:true});
   // Missing weapons can leave a draft; a placement itself must still have valid support and access.
   if(!checked.ok||(!checked.ready&&!checked.reason?.startsWith('Place at least one cannon')))throw Error(checked.error??checked.reason);
  }else throw Error('Unknown shipyard action.');
 }
 return {boat,cost};
}
export function equipmentLabel(item){return SHIPYARD_SHOP[item.kind]?.label??fittingItem(item.model)?.name??item.kind;}
export const canStoreEquipment=item=>Boolean(item&&(item.kind==='helm'||Object.hasOwn(SHIPYARD_SHOP,item.kind)));
export function requireSteeringWheel(boat){if(!boat.items.some(i=>i.kind==='helm'&&i.placement))throw Error('Place a steering wheel before saving your ship.');}
export const SHIPYARD_COMMAND_FIELDS=Object.freeze({convert:[],expand:['axis'],deck:['mode'],buy:['kind'],model:['itemId','model'],chain:['itemId'],store:['itemId'],place:['itemId','placement']});
export const SHIPYARD_ACTIONS=Object.freeze(Object.keys(SHIPYARD_COMMAND_FIELDS));
export const MAX_SHIPYARD_EDITS=40;
