export const DEFAULT_PLAYER_COLORS=Object.freeze({head:78,body:125,legs:125,feet:95});
export const PLAYER_COLOR_FIELDS=Object.freeze(['head','body','legs','feet']);
export function playerColors(actor){
 const outfit=actor?.character?.outfit??actor?.outfit??{};
 return Object.fromEntries(PLAYER_COLOR_FIELDS.map(k=>[k,Number.isInteger(outfit[k])&&outfit[k]>=0&&outfit[k]<=132?outfit[k]:DEFAULT_PLAYER_COLORS[k]]));
}
/** Source paint and native height distinguish clothing from skin, metal and red accents. */
export function playerColorRegion([r,g,b],{z,part}){
 if(part==='warrior-sword')return 0;
 if(z>8&&r>80&&r>g*1.15&&g>b*1.8&&g>35)return 1;
 const lower=part==='warrior-left-leg'||part==='warrior-right-leg'||z< -3;
 if(lower&&z< -9&&(r>g+8&&g>b+4||Math.max(r,g,b)-Math.min(r,g,b)<20))return 4;
 if(b>20&&b>r*1.25&&b>g*1.15)return lower?3:2;
 return 0;
}
