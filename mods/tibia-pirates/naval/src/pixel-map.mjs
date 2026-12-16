export const PIXEL_MAP_LIMITS=Object.freeze({side:1024,file:262144});
// Classic map colours; one flat colour per tile, with no sprite textures.
export const PIXEL_MAP_PALETTE=Object.freeze(['#000000','#003399','#339900','#006600','#999999','#996633','#666666','#cccc66','#cc6600','#ffffff']);
export function pixelMapSize(width,height){const scale=Math.min(1,PIXEL_MAP_LIMITS.side/width,PIXEL_MAP_LIMITS.side/height);return {width:Math.max(1,Math.ceil(width*scale)),height:Math.max(1,Math.ceil(height*scale))};}
export function pixelMapColor(model,name=''){
 if(model===25||/^(water|sea|ocean|shallow water)$/.test(name))return 1;
 if(model<22)return model>=18?7:6;
 if(model===24||/mountain|rock|boulder/.test(name))return 6;
 if(model===23)return 8;
 if(/sand|beach/.test(name))return 7;
 if(/snow|ice/.test(name))return 9;
 if(/dirt|earth|mud|gravel/.test(name))return 5;
 if(/floor|pavement|cobble|tile|marble|stone/.test(name))return 4;
 return 2;
}
export function validatePixelMapDescriptor(d){
 const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
 if(!d||d.version!==1||!/^[a-f0-9]{64}$/.test(d.revision??'')||![d.width,d.height].every(n=>int(n,1,PIXEL_MAP_LIMITS.side))||![d.worldWidth,d.worldHeight].every(n=>int(n,128,2048))||!Array.isArray(d.files)||d.files.length!==16||d.files.some((f,i)=>f.filename!==`pixel-map/f${i}.png`||!int(f.bytes,1,PIXEL_MAP_LIMITS.file)))throw Error('Invalid bounded pixel map.');return d;
}
export function pixelMapWindow(map,width,height,point,local=false,span=96){const w=local?Math.min(Math.max(16,Math.min(192,span)),map.width):map.width,h=local?w*height/width:map.height;return {left:local?point.x-w/2:0,bottom:local?point.y-h/2:0,width:w,height:h};}
export function pixelMapWorldPoint(view,x,y,width,height){return {x:view.left+x/width*view.width,y:view.bottom+(1-y/height)*view.height};}
export function pixelMapPoint(view,p,width,height){return {x:(p.x-view.left)/view.width*width,y:(view.bottom+view.height-p.y)/view.height*height};}
