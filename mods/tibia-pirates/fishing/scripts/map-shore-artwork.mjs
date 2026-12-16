import {shoreConnection,shoreTerrain} from '../../naval/src/shore-banks.mjs';
import {nativeMapCommands} from '../src/native-map.mjs';
import {structureKind} from '../src/coast-world.mjs';

// Extended collision banks can span several wet cells. The artwork belongs
// to the original tile, including its stack order and coordinate-based pattern.
export function mapShoreArtwork(tiles,types,mapping,catalog,origin){
 const mappedEdges=new Map();
 const edge=item=>shoreConnection(item.id,catalog.get(item.id)?.name);
 const builtFloor=item=>{
  const def=catalog.get(item.id);
  return def&&structureKind(def)==='floor'&&!shoreTerrain(def.name);
 };
 for(const tile of tiles){
  if(tile.z!==7||tile.items.some(builtFloor))continue;
  const hasBorder=tile.items.some(edge);
  const layers=tile.items.filter(item=>{
   const def=catalog.get(item.id);
   return edge(item)||def&&(def.flags&3)&&shoreTerrain(def.name);
  });
  if(!hasBorder&&!layers.some(item=>catalog.get(item.id).flags&2))continue;
  const draws=nativeMapCommands([{...tile,items:layers}],types,mapping,tile);
  mappedEdges.set((tile.x-origin.x)+':'+(tile.y-origin.y),{draws,hasBorder});
 }
 return mappedEdges;
}
