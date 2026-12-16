import {SCENERY_SPRITE_LIMIT,validateScenerySpriteSpec} from './scenery-sprites.mjs';
import {RENDER_DISTANCE} from '../../naval/src/view-distance.mjs';
import {LAND_VERTICAL_LAYOUT} from '../../naval/src/land-surfaces.mjs';
export const SCENERY_LIMITS=Object.freeze({index:1048576,geometry:64*1048576,placements:16*1048576,range:1048576,sector:65536,models:2048,pages:32,instances:12000,geometryCache:8*1048576,textureCache:24*1048576,radius:RENDER_DISTANCE.far});
const integer=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const revision=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const fail=()=>{throw Error('Invalid bounded world scenery resource.');};
export function sceneryFileLimit(name){return name==='scenery/index.json'?SCENERY_LIMITS.index:name==='scenery/geometry.bin'?SCENERY_LIMITS.geometry:name==='scenery/placements.bin'?SCENERY_LIMITS.placements:name==='scenery/sprites.bin'?SCENERY_SPRITE_LIMIT:/^scenery\/p\d+-(lit|glow)\.png$/.test(name)?4*1048576:0;}
export function validateSceneryDescriptor(d){
 if(!d||d.filename!=='scenery/index.json'||!revision(d.revision)||!Array.isArray(d.files)||d.files.length<3||d.files.length>68)fail();const names=new Set();
 if(d.nativeSpriteOrigins!==undefined){
  const origins=d.nativeSpriteOrigins;
  if(!origins||typeof origins!=='object'||Array.isArray(origins)||Object.keys(origins).length>SCENERY_LIMITS.models)fail();
  for(const [id,v] of Object.entries(origins))if(!/^[1-9]\d{0,4}$/.test(id)||!Array.isArray(v)||v.length!==2||!v.every(n=>integer(n,-4096,4096)))fail();
 }
 for(const f of d.files){const limit=sceneryFileLimit(f.filename);if(!limit||names.has(f.filename)||!integer(f.bytes,0,limit))fail();names.add(f.filename);}for(const name of ['scenery/index.json','scenery/geometry.bin','scenery/placements.bin'])if(!names.has(name))fail();return d;
}
export function validateSceneryIndex(w){
 if(w?.vertical&&Object.entries(LAND_VERTICAL_LAYOUT).some(([k,v])=>w.vertical[k]!==v))fail();
 if(w?.collisionRevision&&!revision(w.collisionRevision))fail();
 if(w?.heights){if(!Array.isArray(w.heights)||w.heights.length>65536)fail();const keys=new Set();for(const h of w.heights){if(!Array.isArray(h)||h.length!==4||!h.every(Number.isSafeInteger)||Math.abs(h[0])>4096||Math.abs(h[1])>4096||h[2]<0||h[2]>15||Math.abs(h[3])>3500||keys.has(h.slice(0,3).join(':')))fail();keys.add(h.slice(0,3).join(':'));}}
 if(!w||w.version!==1||!revision(w.revision)||!w.origin||![w.origin.x,w.origin.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=2048)||!Array.isArray(w.models)||!integer(w.models.length,1,SCENERY_LIMITS.models)||!Array.isArray(w.pages)||!integer(w.pages.length,1,SCENERY_LIMITS.pages)||!Array.isArray(w.sectors)||w.sectors.length>1024)fail();
 const ids=new Set();let end=0;for(const [index,m] of w.models.entries()){if((m.placementKind!==undefined&&m.placementKind!=='tile')||!integer(m.id,1,65535)||(m.variant===undefined?ids.has(m.id):m.variant!==index||!ids.has(m.id))||!integer(m.offset,end,SCENERY_LIMITS.geometry)||m.offset%4||!integer(m.length,1,SCENERY_LIMITS.range)||!integer(m.vertices,3,20000)||!integer(m.indices,3,60000)||m.indices%3||m.length!==m.vertices*32+m.indices*4||!integer(m.page,0,w.pages.length-1)||!Array.isArray(m.bounds)||m.bounds.length!==6||!m.bounds.every(n=>Number.isFinite(n)&&Math.abs(n)<=64)||[0,1,2].some(i=>m.bounds[i]>m.bounds[i+3]))fail();end=m.offset+m.length;if(end>SCENERY_LIMITS.geometry)fail();ids.add(m.id);}
 for(const [i,p]of w.pages.entries())if(p.lit!==`scenery/p${i}-lit.png`||p.glow!==`scenery/p${i}-glow.png`||!integer(p.width,4,1024)||!integer(p.height,4,1024))fail();
 for(const m of w.models)if(m.billboard!==undefined){const b=m.billboard,p=w.pages[b?.page];if(!b||!integer(b.page,0,w.pages.length-1)||!Array.isArray(b.rect)||b.rect.length!==4||!b.rect.every(n=>integer(n,0,1024))||b.rect[2]<1||b.rect[3]<1||b.rect[0]+b.rect[2]>p.width||b.rect[1]+b.rect[3]>p.height||!Array.isArray(b.pivot)||b.pivot.length!==2||!b.pivot.every((n,i)=>Number.isFinite(n)&&n>=0&&n<=b.rect[i+2])||!Array.isArray(b.anchor)||b.anchor.length!==3||!b.anchor.every(n=>Number.isFinite(n)&&Math.abs(n)<=64)||b.rotation!==Math.PI/4)fail();}
 let spriteEnd=0;for(const m of w.models)if(m.sprite!==undefined){validateScenerySpriteSpec(m.sprite);if(m.sprite.offset<spriteEnd)fail();spriteEnd=m.sprite.offset+m.sprite.length;}
 const keys=new Set();end=0;for(const s of w.sectors){if(!Array.isArray(s)||![5,6].includes(s.length)||!integer(s[0],0,2048)||!integer(s[1],0,2048)||![16,32,64].includes(s[5]??64)||s[0]%(s[5]??64)||s[1]%(s[5]??64)||keys.has(s[0]+':'+s[1])||!integer(s[2],end,SCENERY_LIMITS.placements)||!integer(s[3],8,SCENERY_LIMITS.sector)||s[3]!==s[4]*8||s[2]+s[3]>SCENERY_LIMITS.placements)fail();keys.add(s[0]+':'+s[1]);end=s[2]+s[3];}return w;
}
export function decodeSceneryPlacements(bytes,modelCount){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength%8||bytes.byteLength>SCENERY_LIMITS.sector)fail();const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),out=[];
 for(let i=0;i<bytes.byteLength;i+=8){const p={x:view.getUint16(i,true),y:view.getUint16(i+2,true),model:view.getUint16(i+4,true),z:view.getUint8(i+6),elevation:view.getUint8(i+7)};if(p.x>2048||p.y>2048||p.model>=modelCount||p.z>15)fail();out.push(p);}return out;
}
export function decodeSceneryGeometry(bytes,m){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength!==m.length||bytes.byteLength>SCENERY_LIMITS.range)fail();const buffer=bytes.byteOffset%4?bytes.slice().buffer:bytes.buffer,offset=bytes.byteOffset%4?0:bytes.byteOffset,n=m.vertices,position=new Float32Array(buffer,offset,n*3),normal=new Float32Array(buffer,offset+n*12,n*3),uv=new Float32Array(buffer,offset+n*24,n*2),index=new Uint32Array(buffer,offset+n*32,m.indices);
 if([position,normal,uv].some(a=>a.some(v=>!Number.isFinite(v)))||position.some(v=>Math.abs(v)>64)||normal.some(v=>Math.abs(v)>1.001)||uv.some(v=>v<0||v>1)||index.some(i=>i>=n))fail();return {position,normal,uv,index};
}
export function scenerySectors(index,eye,radius=SCENERY_LIMITS.radius){
 const x=eye.x-index.origin.x,y=eye.z+index.origin.y;return index.sectors.filter(s=>Math.hypot(Math.max(s[0]-x,0,x-s[0]-(s[5]??64)),Math.max(s[1]-y,0,y-s[1]-(s[5]??64)))<radius).sort((a,b)=>Math.hypot(a[0]+(a[5]??64)/2-x,a[1]+(a[5]??64)/2-y)-Math.hypot(b[0]+(b[5]??64)/2-x,b[1]+(b[5]??64)/2-y));
}
