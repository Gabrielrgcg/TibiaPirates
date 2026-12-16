export const STARTING_MATCH_GOLD=1000;
export const PVP_ITEMS=Object.freeze([
 Object.freeze({id:'hammer',name:'Repair hammer',price:400,description:'Slot 3 · Face damaged parts to repair using ship supplies.'}),
 Object.freeze({id:'net',name:'Capture net',price:300,description:'Slot 3 · Three throws · Restrain enemies for 3 seconds.'}),
 Object.freeze({id:'glasses',name:'Navigator glasses',price:600,description:'Passive · Personal spotting increases from 80 m to 100 m.'}),
]);
export function validBuild(build){return Boolean(build&&Array.isArray(build.items)&&build.items.length<=1&&build.items.every(id=>PVP_ITEMS.some(i=>i.id===id))&&Number.isInteger(build.gold)&&build.gold===STARTING_MATCH_GOLD-build.items.reduce((n,id)=>n+PVP_ITEMS.find(i=>i.id===id).price,0)&&build.gold>=0);}
