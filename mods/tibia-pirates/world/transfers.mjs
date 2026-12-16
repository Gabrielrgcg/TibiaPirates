import {LAND_SURFACE_FLOOR} from '../naval/src/land-surfaces.mjs';
import {describeItem} from './items.mjs';
import {randomUUID} from 'node:crypto';
import {slideOnShip} from '../naval/src/ship-barriers.mjs';
import {clearance} from '../naval/src/deck-collision.mjs';
import {localToWorld,worldToLocal,shipObjects} from '../naval/src/naval-core.mjs';
import {deckContains,deckElevation} from '../naval/src/deck-geometry.mjs';
import {seaHeight} from '../naval/src/weapon-ballistics.mjs';

const roots=new Set(['inventory','depot']);
export function itemTree(items,uid){const ids=new Set([uid]);for(let depth=0;depth<=16;depth++){let changed=false;for(const item of items)if(ids.has(item.parent)&&!ids.has(item.uid)){ids.add(item.uid);changed=true;}if(!changed)return items.filter(i=>ids.has(i.uid));}throw Error('Container nesting exceeds its limit.');}
const signature=i=>JSON.stringify(Object.fromEntries(Object.entries(i).filter(([k])=>!['uid','parent','slot','count','nativeSource'].includes(k)).sort(([a],[b])=>a.localeCompare(b))));

/** Shared transactional item movement for inventory, external containers and the ground. */
export class WorldItems{
 constructor(world){this.world=world;}
 point(object){const w=this.world;if(object.support){const ship=w.ships.find(s=>s.id===object.support.shipId);if(!ship)throw Error('The supporting vessel is unavailable.');const p=localToWorld(ship,object.support.local);return {...p,z:seaHeight(w,ship)+object.support.local.z};}return object.position;}
 requireNear(a,point,range=2,allowed=[],floating=false){const w=this.world,p=w.point(a);if(!point||a.dead||a.flight||a.water&&!(floating&&a.water.floor===LAND_SURFACE_FLOOR)||Math.hypot(p.x-point.x,p.y-point.y)>range||Math.abs(p.z-point.z)>1.1)throw Error('Move closer on the same floor, with a clear path.');const hit=w.land.ray({...p,z:p.z+1.2},{...point,z:point.z+1.2});if(hit&&!allowed.includes(hit.id))throw Error('Move closer on the same floor, with a clear path.');}
 quest(c,a,id){
  const w=this.world,o=w.content.objects.find(o=>o.id===id&&['chest','native-chest'].includes(o.kind));if(!o)throw Error('Quest container not found.');this.requireNear(a,o.point);
  const key='quest:'+c.id+':'+id;let object=w.store.object(key);if(object)return object;
  const complete=o.kind==='native-chest'?c.quests.nativeChests?.[id]:c.quests[o.quest]?.chest||c.quests[o.quest]?.complete,items=[];
  const add=(rows,parent='inventory',depth=0)=>{if(depth>16)throw Error('Quest container nesting exceeds its limit.');for(const r of rows){const def=w.store.catalogue.get(r.type);let remaining=r.count??1;while(remaining>0){const count=Math.min(remaining,def.stack),i={uid:randomUUID(),type:r.type,count,parent,...(r.actionId?{actionId:r.actionId}:{})};items.push(i);remaining-=count;if(r.children?.length)add(r.children,i.uid,depth+1);}}};
  if(!complete)add(o.rewards??[{type:o.type}]);object={id:key,kind:'quest-container',owner:c.id,source:id,name:o.name,position:o.point,revision:0,items};w.store.putObject('quest-container',object);return object;
 }
 resolve(c,a,location,{create=false,ignoreObjectId=null}={}){
  if(!location||typeof location!=='object'||Array.isArray(location)||!['inventory','depot','cargo','world','quest','ground'].includes(location.kind))throw Error('Invalid item location.');
  const w=this.world,parent=location.parent??(location.kind==='depot'?'depot':'inventory');let items,revision,key,object;
  if(location.kind==='inventory'||location.kind==='depot'){
   items=c.items;revision=c.inventoryRevision;key='inventory';if(!roots.has(parent)){const p=w.store.item(c,parent);if(!w.store.catalogue.get(p.type).container)throw Error('This item is not a container.');if(w.store.inDepot(c,p))this.depot(a);}else if(parent==='depot')this.depot(a);
  }else if(location.kind==='cargo'){
   const ship=w.ships.find(s=>s.id===c.boat?.id);if(!ship||!w.permission(a,ship)||a.activeShipId!==ship.id||a.terrainSupport||a.water)throw Error('Stand aboard your vessel to handle cargo.');
   items=c.boat.cargo;revision=c.boat.cargoRevision??0;key='cargo';
  }else{
   if(location.kind==='ground'){
    if(!create)throw Error('Choose an existing ground item.');const {point,support}=this.dropPoint(a,location,ignoreObjectId);
    object={id:'ground:'+randomUUID(),kind:'ground',position:point,support,supportSurface:location.surfaceId,owner:c.id,protectedUntil:w.epoch()+30,expires:w.epoch()+1200,name:'Ground items',items:[],revision:0};
   }else if(location.kind==='quest')object=this.quest(c,a,location.objectId);
   else{object=w.store.object(location.objectId)??structuredClone(w.nativeItems?.get(location.objectId));if(!object||!['corpse','ground','map-item'].includes(object.kind))throw Error('World container not found.');}
   if(object.expires<=w.epoch())throw Error('This loot has expired.');if(object.protectedUntil>w.epoch()&&object.owner!==c.id)throw Error('This corpse is protected for its owner.');
   this.requireNear(a,this.point(object),2,w.nativeItems?.entries.get(object.native)?.solidIds??[],object.floating===true);items=object.items;revision=object.revision??0;key=object.id;
  }
  if(!Array.isArray(items))throw Error('Container is unavailable.');
  if(!roots.has(parent)){const container=items.find(i=>i.uid===parent);if(!container||!w.store.catalogue.get(container.type).container)throw Error('Container not found.');}
  return {items,revision,key,object,parent,location:{...location,parent},slot:location.slot,commit:()=>{if(key==='inventory')c.inventoryRevision++;else if(key==='cargo')c.boat.cargoRevision=(c.boat.cargoRevision??0)+1;else{object.revision=(object.revision??0)+1;w.store.putObject(object.kind==='quest-container'?'quest-container':object.kind==='map-item'?'map-item':'corpse',object);}}};
 }
 depot(a){const w=this.world,n=w.content.npcs.find(n=>n.role==='depot'&&w.near(a,n.point,3));if(!n)throw Error('Stand beside a depot keeper to access storage.');this.requireNear(a,n.point,3);}
 dropPoint(a,location,ignoreObjectId=null){
  const w=this.world,p=location.point;if(!p||!['x','y','z'].every(k=>Number.isFinite(p[k])))throw Error('Choose a valid ground surface.');
  if(location.shipId){
   const ship=w.ships.find(s=>s.id===location.shipId);if(!ship||a.activeShipId!==ship.id||!w.permission(a,ship)||a.terrainSupport)throw Error('Choose your reachable vessel deck.');
   const h=seaHeight(w,ship),local=location.local?{...location.local}:{...worldToLocal(ship,p),z:p.z-h};if(!['x','y','z'].every(k=>Number.isFinite(local[k]))||!deckContains(local,ship)||Math.abs(deckElevation(local,ship)-local.z)>.2)throw Error('No supporting deck here.');local.z=deckElevation(local,ship);
   const point={...localToWorld(ship,local),z:h+local.z};this.requireNear(a,point);const objects=shipObjects(ship).filter(o=>o.id!=='world-item:'+ignoreObjectId),trace=slideOnShip(a.local,{x:local.x-a.local.x,y:local.y-a.local.y},objects,ship,{radius:.05,height:.1});if(objects.some(o=>clearance(local,o,.05)<0)||Math.hypot(trace.local.x-local.x,trace.local.y-local.y)>.05)throw Error('Choose a clear reachable part of the deck.');return {point,support:{shipId:ship.id,local}};
  }
  this.requireNear(a,p);const support=w.land.support(p,{rise:.2,drop:.2});if(!support||location.surfaceId&&location.surfaceId!==support.id||!w.land.clearance({...p,z:support.z},.15))throw Error('No clear supporting surface here.');return {point:{...p,z:support.z}};
 }
 transfer(a,request){
  const w=this.world,id=a.id;w.flush(id);let worldChanged=false;
  const result=w.store.transact(w.owner(id),id,request.receipt,request,c=>{
   const move=request.action==='transfer-item'?request:this.legacyRequest(c,a,request),originalWeight=w.store.weight(c),originalItemCount=c.items.length;
   const source=this.resolve(c,a,move.from),destination=this.resolve(c,a,move.to,{create:true,ignoreObjectId:source.object?.id});
   if(source.key===destination.key){destination.items=source.items;destination.object=source.object;destination.commit=source.commit;}
   worldChanged=[source.object,destination.object].some(o=>o&&['ground','map-item'].includes(o.kind));
   if(!Number.isSafeInteger(move.sourceRevision)||move.sourceRevision!==source.revision||!Number.isSafeInteger(move.destinationRevision)||move.destinationRevision!==destination.revision)throw Error('Container changed; try the move again.');
   if(destination.object?.kind==='quest-container')throw Error('Quest containers only allow taking rewards.');
   const item=source.items.find(i=>i.uid===move.uid);if(!item||item.parent!==source.parent)throw Error('Item not found in its source container.');
   if(source.key==='inventory'&&w.store.inDepot(c,item))this.depot(a);
   const count=move.count;if(!Number.isSafeInteger(count)||count<1||count>item.count)throw Error('Invalid transfer quantity.');
   const tree=itemTree(source.items,item.uid),def=w.store.catalogue.get(item.type);
   if(destination.object?.kind==='ground'&&tree.some(i=>i.nativeSource))destination.object.expires=Number.MAX_SAFE_INTEGER;
   if(source.object&&def.pickupable===false&&move.to.kind!=='ground')throw Error('This item can only be moved on the ground.');
   if(destination.object&&['ground','map-item'].includes(destination.object.kind)&&destination.parent==='inventory'&&move.to.kind!=='ground'){
    const target=destination.items.find(i=>i.uid===move.to.mergeUid);if(!target||def.stack<=1||signature(target)!==signature(item)||target.count+count>def.stack)throw Error('Choose empty ground or a compatible stack with enough space.');
   }
   if((destination.object||destination.key==='cargo')&&tree.some(i=>w.store.catalogue.get(i.type).quest))throw Error('Personal quest items cannot be dropped or stored in cargo.');
   if(destination.parent===item.uid||tree.some(i=>i.uid===destination.parent))throw Error('A container cannot contain itself or its descendants.');
   if(def.container&&count!==item.count)throw Error('Containers cannot be split.');
   if(source.object&&item.parent==='inventory'&&['map-item','ground'].includes(source.object.kind)&&w.nativeItems)w.nativeItems.requireMovable({...source.object,native:source.object.native??item.nativeSource},a,item);
   if(move.to.kind==='ground')w.nativeItems?.requirePlacement(item,destination,source);
   const displaced=destination.slot&&destination.items.find(i=>i.slot===destination.slot&&i.uid!==item.uid);
   if(displaced&&source.object?.kind==='quest-container')throw Error('Free the equipment slot before taking this reward.');
   if(displaced){const back=itemTree(destination.items,displaced.uid);for(const i of back){destination.items.splice(destination.items.indexOf(i),1);source.items.push(i);}displaced.parent=item.parent;delete displaced.slot;if(item.slot)displaced.slot=item.slot;}
   let moved;if(count===item.count){moved=item;for(const i of tree)source.items.splice(source.items.indexOf(i),1);}else{item.count-=count;moved={...item,uid:randomUUID(),count};}
   moved.parent=destination.parent;delete moved.slot;if(destination.slot)moved.slot=destination.slot;
   let remaining=moved.count;
   if(def.stack>1&&!destination.slot){const matches=destination.items.filter(i=>i.parent===destination.parent&&!i.slot&&i.count<def.stack&&signature(i)===signature(moved));if(move.to.mergeUid)matches.sort((a,b)=>Number(b.uid===move.to.mergeUid)-Number(a.uid===move.to.mergeUid));for(const existing of matches){const take=Math.min(remaining,def.stack-existing.count);existing.count+=take;remaining-=take;if(!remaining)break;}}
   if(remaining){moved.count=remaining;destination.items.push(moved);if(def.container)for(const child of tree)if(child!==item)destination.items.push(child);}
   for(const entry of new Map([[source.key,source],[destination.key,destination]]).values()){
    if(entry.key==='inventory'){w.store.assertInventory(c,{capacity:false,existingItems:originalItemCount});if(w.store.weight(c)>Math.max(c.capacity,originalWeight))throw Error('Not enough capacity.');}else w.store.assertInventory({items:entry.items,capacity:entry.key==='cargo'?2000:Infinity,bank:0},{capacity:entry.key==='cargo'});entry.commit();
   }
   if(source.object?.kind==='ground'&&!source.items.length)w.store.deleteObject(source.object.id);
   this.claimQuest(c,source.object);

   return {ok:true,...(destination.object?{objectId:destination.object.id}:{}),inventoryRevision:c.inventoryRevision};
  });
  w.characters.set(id,w.store.character(w.owner(id),id));const c=w.character(id);if(c.boat)w.fleet.records.set(c.boat.id,c.boat);if(worldChanged)w.nativeItems?.invalidate();w.snapshotTime=null;return result;
 }
 claimQuest(c,object){if(object?.kind!=='quest-container'||object.items.length)return;const o=this.world.content.objects.find(o=>o.id===object.source);if(o.kind==='native-chest'){c.quests.nativeChests??={};c.quests.nativeChests[o.id]=true;}else{c.quests[o.quest]??={};c.quests[o.quest].chest=true;}}
 legacyRequest(c,a,request){
  const w=this.world,action=request.action;let from={kind:'inventory'},to={kind:'inventory',parent:request.parent??'inventory',...(request.slot?{slot:request.slot}:{})};
  if(action==='loot')from={kind:'world',objectId:request.objectId};
  if(action==='cargo'){from={kind:request.operation==='take'?'cargo':'inventory'};to={kind:request.operation==='take'?'inventory':'cargo'};}
  if(action==='depot')to={kind:request.parent==='inventory'?'inventory':'depot'};
  const source=this.resolve(c,a,from),item=source.items.find(i=>i.uid===request.uid);if(!item)throw Error('Item not found in its source container.');from={...from,parent:item.parent};
  if(action==='drop-item')to={kind:'ground',point:w.point(a),...(a.activeShipId?{shipId:a.activeShipId}:{})};
  const destination=to.kind==='ground'?{revision:0}:this.resolve(c,a,to);
  return {uid:item.uid,count:item.count,from,to,sourceRevision:source.revision,destinationRevision:destination.revision};
 }
 use(a,request){
  const w=this.world;w.flush(a.id);let worldChanged=false;const result=w.store.transact(w.owner(a.id),a.id,request.receipt,request,c=>{
   const entry=this.resolve(c,a,request.location);worldChanged=Boolean(entry.object&&['ground','map-item'].includes(entry.object.kind));const item=entry.items.find(i=>i.uid===request.uid&&i.parent===entry.parent);if(!item)throw Error('Item not found.');const def=w.store.catalogue.get(item.type),external=entry.key!=='inventory',user=external?{...c,items:entry.items,capacity:Infinity}:c;
   if(def.toggle)w.rpg.useLight(user,item.uid,w.epoch());else{if((c.consumeUntil??0)>w.epoch())throw Error('You are exhausted.');w.rpg.consume(user,item.uid,w.epoch());user.consumeUntil=w.epoch()+1;}
   if(external){for(const key of ['hp','mana','food','potionUntil','consumeUntil'])if(user[key]!==undefined)c[key]=user[key];entry.items.splice(0,entry.items.length,...user.items);entry.commit();}this.claimQuest(c,entry.object);
   return {ok:true};
  });w.characters.set(a.id,w.store.character(w.owner(a.id),a.id));a.hp=w.character(a.id).hp;if(worldChanged)w.nativeItems.invalidate();w.snapshotTime=null;return result;
 }
 open(a,location,receipt){
  const w=this.world;let panel;
  if(location.kind==='quest'){w.flush(a.id);w.store.transact(w.owner(a.id),a.id,receipt,{action:'open-container',location},c=>{this.quest(c,a,location.objectId);return {ok:true};});w.characters.set(a.id,w.store.character(w.owner(a.id),a.id));}
  panel=this.panel(a,location);a.openContainers??=[];const key=JSON.stringify(panel.location);a.openContainers=a.openContainers.filter(l=>JSON.stringify(l)!==key);a.openContainers.push(panel.location);a.openContainers=a.openContainers.slice(-16);return {ok:true,container:panel};
 }
 panel(a,location){
  const w=this.world,c=w.character(a.id),entry=this.resolve(c,a,location),container=entry.items.find(i=>i.uid===entry.parent),name=container?w.store.catalogue.get(container.type).name:entry.object?.name??(location.kind==='depot'?'Depot':location.kind==='cargo'?'Vessel cargo':'Carried items');
  const items=entry.items.filter(i=>i.parent===entry.parent&&(!i.slot||entry.parent!=='inventory'||entry.object)).map(i=>({...i}));
  return {id:JSON.stringify(entry.location),location:entry.location,name,revision:entry.revision,capacity:container?w.store.catalogue.get(container.type).container:1000,parent:container?{...entry.location,parent:container.parent}:null,items};
 }
 panels(a){const panels=[];a.openContainers=(a.openContainers??[]).filter(location=>{try{panels.push(this.panel(a,location));return true;}catch{return false;}});return panels;}
 close(a,location){a.openContainers=(a.openContainers??[]).filter(l=>JSON.stringify(l)!==JSON.stringify(location));return {ok:true};}
 inspect(a,target){
  const w=this.world,c=w.character(a.id);if(target.kind==='item'){const entry=this.resolve(c,a,target.location),item=entry.items.find(i=>i.uid===target.uid);if(!item)throw Error('Item not found.');const d=w.store.catalogue.get(item.type);return {ok:true,message:describeItem(d,item)};}
  const object=w.interactions.resolve(a,target.id);
  if(object.spawn){const def=w.species.get(object.type);return {ok:true,message:'You see '+(def.description??def.name)+'.'};}
  const root=object.items?.find(i=>i.parent==='inventory'),item=object.type?object:root;
  if(item&&w.store.catalogue.items.has(String(item.type))&&!String(object.id).startsWith('corpse:'))return {ok:true,message:describeItem(w.store.catalogue.get(item.type),item)};
  return {ok:true,message:'You see '+(object.name??object.kind??'an object')+'.'};
 }
}
