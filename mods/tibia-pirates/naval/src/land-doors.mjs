export function makeDoorPairs(tables){
 const pairs=new Map();for(const [closedName,openName,restricted]of [['closedDoors','openDoors',false],['closedExtraDoors','openExtraDoors',false],['closedQuestDoors','openQuestDoors',true],['closedLevelDoors','openLevelDoors',true]]){
  const closed=tables[closedName]??[],opened=tables[openName]??[];for(let i=0;i<closed.length;i++)if(opened[i]){const pair={closed:closed[i],open:opened[i],restricted};pairs.set(closed[i],pair);pairs.set(opened[i],pair);}
 }
 for(const [i,id]of (tables.lockedDoors??[]).entries()){const pair=pairs.get(tables.closedDoors?.[i]);pairs.set(id,{closed:id,open:pair?.open??id,restricted:true});}return pairs;
}
export function sourceDoorState(tile,item,catalog,pairs){
 const pair=pairs?.get(item.id),restricted=Boolean(tile.houseId)||catalog.classes(item.id).some(c=>['door-locked','door-quest','door-level'].includes(c))||Boolean(item.attrs?.some(a=>a.id===4||a.id===5))||Boolean(pairs&&!pair)||Boolean(pair?.restricted);
 return {restricted,open:!restricted&&(pair?item.id===pair.open:(catalog.name?.(item.id)??'').startsWith('open ')),closed:pair?.closed??item.id,opened:pair?.open??item.id};
}
