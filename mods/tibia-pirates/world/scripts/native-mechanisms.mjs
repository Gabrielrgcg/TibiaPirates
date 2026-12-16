import {fixtureProfile} from '../web/lighting.mjs';
import {readFileSync} from 'node:fs';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {loadDatapackCatalog} from '../../../../tools/otbm-slice/src/catalog.ts';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {createHash} from 'node:crypto';

/** Export only native ordinary mechanisms; house, quest and level permissions remain restricted. */
export function nativeMechanisms(selection,origin,otb,fields=new Map(),fishing=null,lights=[],lightsOnly=false){
 const catalog=loadDatapackCatalog('third_party/tfs/data'),b=selection.inventory.sourceBounds,mechanisms=[];
 const point=t=>({x:origin.x+t.x-b.x1+.5,y:origin.y-(t.y-b.y1+.5),z:landFloorHeight(t.z)}),attribute=(item,id)=>item.attrs.find(a=>a.id===id)?.value;
 const reward=item=>({type:item.id,count:otb.get(item.id)?.flags&128?Math.max(1,Number(attribute(item,15)??1)):1,...(catalog.classes(item.id).includes('key')?{actionId:attribute(item,4)}:{}),children:item.items.map(reward)});
 const source=readFileSync('assets/map/master.otbm');if(createHash('sha256').update(source).digest('hex')!==selection.inventory.sourceSha256)throw Error('Native mechanism source differs from the selected map.');
 for(const tile of tilesInBoxes(source,[{...b,z1:0,z2:15}])){
  if(!selection.member(tile))continue;
  for(const item of tile.items)if(fixtureProfile(item.id)&&(tile.houseId||!(otb.get(item.id)?.flags&64))){const p=point(tile);lights.push([p.x,p.y,tile.z,item.id]);}
  if(tile.houseId||lightsOnly)continue;
  if(fishing){const water=tile.items.find(i=>fishing.ids.has(i.id));if(water){const p=point(tile);fishing.rows.push([p.x-.5,p.y-.5,1,1,p.z,[493,7236].includes(water.id)?water.id:4608]);}}
  for(const item of tile.items){const classes=catalog.classes(item.id),p=point(tile),aid=attribute(item,4),uid=attribute(item,5),id='native:'+tile.x+':'+tile.y+':'+tile.z+':'+item.id;
   if(fields.has(item.id))mechanisms.push({id,kind:'hazard',point:p,...fields.get(item.id)});
   if(classes.includes('shovel-hole')&&tile.z<15&&selection.member({...tile,z:tile.z+1})&&!aid&&!uid)mechanisms.push({id,kind:'shovel',point:p,floor:tile.z,type:item.id,opened:item.id+1});
   if(classes.includes('pick-ground')&&[100,105].includes(aid)&&tile.z<15&&selection.member({...tile,z:tile.z+1}))mechanisms.push({id,kind:'pick',point:p,floor:tile.z,type:item.id,opened:392});
   if(classes.includes('door-locked')&&Number.isSafeInteger(aid)&&aid>0&&!uid)mechanisms.push({id:'door:'+Math.floor(p.x)+':'+Math.floor(p.y)+':'+tile.z,kind:'key-door',point:p,actionId:aid,type:item.id});
   if(classes.includes('key')&&Number.isSafeInteger(aid)&&aid>0&&!uid)mechanisms.push({id,kind:'key',point:p,type:item.id,actionId:aid});
   if(classes.includes('container')&&item.items.length&&(!aid||aid===2000)&&!(tile.x===32099&&tile.y===32198&&tile.z===9))mechanisms.push({id,kind:'native-chest',point:p,type:item.id,rewards:item.items.map(reward)});
  }
 }
 return mechanisms;
}
