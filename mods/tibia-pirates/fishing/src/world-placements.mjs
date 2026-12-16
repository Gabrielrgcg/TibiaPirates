export const SCENERY_RENDER_MODES=Object.freeze(['model','billboard','flat']);
const validated=new WeakSet(),zero=Object.freeze([0,0,0]);
export const EMPTY_PLACEMENTS=Object.freeze({version:1,entries:Object.freeze({})});
validated.add(EMPTY_PLACEMENTS);
export const modelPlacementCategory=(kind,name,category=kind)=>kind==='scenery'&&/\bmountain\b/i.test(name)?'mountain':category;
export const recordPlacementCategory=r=>r[3]<22?'wall':({22:'floor',23:'roof',24:'mountain'})[r[3]]??null;
export const recordPlacementKind=r=>r[3]<22?'wall':r[3]<=24?'tile':null;
export const recordPlacementKey=r=>recordPlacementKind(r)?recordPlacementKind(r)+':'+r[5]:null;
export const customLightKey=key=>/^light:new:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key);
export function validateLight(key,light){
 const model=/^light:model:[1-9]\d{0,4}$/.test(key)&&Number(key.slice(12))<=65535;
 const fixed=/^light:fixed:-?\d+(?:\.5)?:-?\d+(?:\.5)?:([0-9]|1[0-5]):\d{1,5}(?::[1-9]\d{0,3})?$/.test(key);
 if(!fixed&&!model&&!customLightKey(key))throw Error('Invalid light ID.');
 if(!light||Object.keys(light).length!==5||!['x','y','floor','height','strength'].every(k=>Number.isFinite(light[k]))||
   Math.abs(light.x)>65535||Math.abs(light.y)>65535||!Number.isInteger(light.floor)||light.floor<(model?-15:0)||light.floor>15||
   light.height<0||light.height>8||light.strength<0||light.strength>2)throw Error('Invalid light position or strength.');
 return Object.freeze({x:light.x,y:light.y,floor:light.floor,height:light.height,strength:light.strength});
}
export const placementKey=(kind,id)=>`${kind}:${id}`;
/** @returns {import('./world-placement-types').PlacementDocument} */
export function validatePlacements(value){
 if(value&&validated.has(value))return value;
 if(!value||value.version!==1||Object.keys(value).some(k=>!['version','entries','renderModes','lights'].includes(k))||!value.entries||Array.isArray(value.entries)||typeof value.entries!=='object'||Object.keys(value.entries).length>256)throw Error('Invalid project placements.');
 const entries={};for(const [key,offset]of Object.entries(value.entries)){
  const match=/^(wall|scenery|tile):([1-9][0-9]{0,4})$/.exec(key);
  if(!match||Number(match[2])>65535||!Array.isArray(offset)||offset.length!==3||!offset.every((n,i)=>Number.isFinite(n)&&Math.abs(n)<=(i===2?2:4)))throw Error('Placement offsets must be within 4 m horizontally and 2 m vertically.');
  entries[key]=Object.freeze(offset.map(n=>Math.round(n*10000)/10000));
 }const renderModes={};if(value.renderModes!==undefined){if(!value.renderModes||typeof value.renderModes!=='object'||Array.isArray(value.renderModes))throw Error('Invalid scenery render modes.');for(const [key,mode]of Object.entries(value.renderModes)){const match=/^scenery:([1-9][0-9]{0,4})$/.exec(key);if(!match||Number(match[1])>65535||!SCENERY_RENDER_MODES.includes(mode))throw Error('Invalid scenery render mode.');renderModes[key]=mode;}}
 if(new Set([...Object.keys(entries),...Object.keys(renderModes)]).size>256)throw Error('Too many edited model IDs.');
 const lights={};
 if(value.lights!==undefined){
  if(!value.lights||typeof value.lights!=='object'||Array.isArray(value.lights)||Object.keys(value.lights).length>256)throw Error('Use at most 256 edited lights.');
  for(const [key,light] of Object.entries(value.lights))lights[key]=validateLight(key,light);
 }
 const result=Object.freeze({version:1,...(Object.keys(lights).length?{lights:Object.freeze(lights)}:{}),entries:Object.freeze(entries),...(Object.keys(renderModes).length?{renderModes:Object.freeze(renderModes)}:{})});validated.add(result);return result;
}
export const placementOffset=(document,kind,id)=>document?.entries[placementKey(kind,id)]??zero;
export const placementRenderMode=(document,kind,id)=>document?.renderModes?.[placementKey(kind,id)]??null;
export function shiftDoor(row,document){const v=placementOffset(document,'wall',row[7]);return v===zero?row:[row[0],row[1]+v[0],row[2]+v[1],row[3]+v[2],...row.slice(4)];}
export function solidOffset(ref,document,doorItems){
 const terrain=/^terrain:\d+:(\d+)$/.exec(ref),prop=/^prop:-?\d+:-?\d+:\d+:(\d+)$/.exec(ref),wall=/^-?\d+:-?\d+:\d+:(\d+)$/.exec(ref),id=terrain?.[1]??prop?.[1]??wall?.[1]??doorItems.get(ref);
 if(!id)return zero;const v=placementOffset(document,terrain?'tile':prop?'scenery':document?.entries['tile:'+id]?'tile':'wall',id);return v[0]||v[1]||v[2]?v:zero;
}
export function shiftSolid(row,document,doorItems){
 const ref=row[7],v=solidOffset(ref,document,doorItems);
 return v===zero?row:[row[0]+v[0],row[1]+v[1],row[2],row[3],row[4]+v[2],row[5]+v[2],row[6],ref];
}
