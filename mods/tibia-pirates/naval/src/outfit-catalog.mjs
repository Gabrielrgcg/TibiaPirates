const families=[['citizen',128,136],['hunter',129,137],['mage',130,138],['knight',131,139],['noble',132,140],['summoner',133,141],['warrior',134,142],['barbarian',143,147],['druid',144,148],['wizard',145,149],['oriental',146,150],['pirate',151,155],['assassin',152,156],['beggar',153,157],['shaman',154,158],['norseman',251,252],['nightmare',268,269],['jester',273,270],['brotherhood',278,279],['demon-hunter',289,288],['yalaharian',325,324],['newly-wed',328,329],['warmaster',335,336],['wayfarer',367,366]];
export const OUTFIT_MODELS=Object.freeze(Object.fromEntries(families.flatMap(([family,male,female])=>[[male,'male'],[female,'female']].map(([looktype,sex])=>[looktype,Object.freeze({looktype,family,sex,template:`outfit-${family}-${sex}.json`})]))));
export const RIGGED_OUTFITS=Object.freeze(Object.fromEntries([[128,'Citizen',24],[129,'Hunter',24],[130,'Mage',24],[134,'Warrior',21]].map(([looktype,name,bones])=>[looktype,Object.freeze({looktype,name,bones,file:looktype+'.glb'})])));
export function characterOutfit(actor){
 const o=actor?.character?.outfit??actor?.outfit,looktype=o?.looktype??o?.type;if(!Number.isInteger(looktype)||!OUTFIT_MODELS[looktype])return null;
 const color=v=>Number.isInteger(v)&&v>=0&&v<=132?v:0;
 return {looktype,head:color(o.head),body:color(o.body),legs:color(o.legs),feet:color(o.feet),addons:Number.isInteger(o.addons)?o.addons&3:0};
}
export function outfitKey(actor){const o=characterOutfit(actor);return o?[o.looktype,o.head,o.body,o.legs,o.feet,o.addons].join(':'):'';}

/** Authored pigment families and semantic part names become explicit import metadata. Skin and metal stay fixed. */
const cloth=new Set([0xff341306,0xff481d09,0xff1e0b04]);
export function colorRegion(part){
 if(part.outfitRegion!==undefined)return part.outfitRegion;
 const n=part.name.toLowerCase();
 if(/hair|braid|ponytail|beard|eyebrow/.test(n))return 'head';
 if(!part.outfit)return null;
 if(/boot|shoe|sandal|slipper|footwear/.test(n))return 'feet';
 if(/trouser|pants|legging/.test(n))return 'legs';
 return cloth.has(part.color>>>0)?'body':null;
}

/** Reapply the authored baseline before hiding replacements; never accumulate toggle changes. */
export function addonVisibility(model,bits){
 const w=model.wardrobe??{},visible=new Map(model.scene.parts.map(p=>[p.id,p.visible!==false]));
 for(const [id,state] of Object.entries(w.addonBaseline??{}))visible.set(id,state.value!==false);
 for(const [slot,g] of Object.entries(w.addons??{})){
  const enabled=Boolean(bits&(1<<(Number(slot)-1)));
  for(const id of g.parts)visible.set(id,enabled&&g.visibility?.[id]?.value!==false);
 }
 for(const [slot,g] of Object.entries(w.addons??{}))if(bits&(1<<(Number(slot)-1)))for(const id of g.replaces??[])visible.set(id,false);
 return visible;
}
