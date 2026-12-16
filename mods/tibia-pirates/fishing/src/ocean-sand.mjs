/** A repeating three-metre patch of rippled sand, stones and sparse branching coral. */
function sandPixels(){
 const width=96,data=new Uint8Array(width*width*4);
 const paint=(x,y,r,g,b)=>data.set([r,g,b,255],4*((y+width)%width*width+(x+width)%width));
 let seed=731;
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 for(let y=0;y<width;y++)for(let x=0;x<width;x++){
  const ripple=Math.sin(2*Math.PI*y/12+Math.sin(2*Math.PI*x/width)*1.6);
  const shade=Math.round(ripple*6+random()*15);paint(x,y,170+shade,154+shade,110+shade);
 }
 for(let i=0;i<26;i++){
  const x=Math.floor(random()*width),y=Math.floor(random()*width);
  paint(x,y,113,122,108);paint(x+1,y,149,151,127);
 }
 for(const [x,y,red,green,blue] of [[17,24,189,100,80],[68,71,171,125,151],[59,66,179,116,126]]){
  for(let j=0;j<8;j++){
   paint(x,y+j,red,green,blue);
   if(j>=2&&j<=5)paint(x-j+1,y+j,red+14,green+8,blue+4);
   if(j>=4)paint(x+j-3,y+j,red+10,green+7,blue+6);
  }
  paint(x-4,y+6,red+19,green+10,blue+8);paint(x+2,y+7,red+19,green+10,blue+8);
 }
 return data;
}
export const oceanSand=sandPixels();
const phase=n=>(n%3+3)%3;
const tiles=new Map();
// x is the west edge, north is the north edge. Native sprite rows run south.
export function oceanSandTile(x,north){
 const col=phase(x),row=phase(north-1),key=col+3*row;
 if(!tiles.has(key)){
  const pixels=new Uint8Array(4096);
  for(let y=0;y<32;y++){
   const start=4*((row*32+31-y)*96+col*32);
   pixels.set(oceanSand.subarray(start,start+128),128*y);
  }
  tiles.set(key,pixels);
 }
 return tiles.get(key);
}
export function oceanShorePixels(source,sand,exposed){
 const pixels=sand.slice();
 for(let i=0;i<source.length;i+=4){
  const r=source[i],g=source[i+1],b=source[i+2];
  if(!source[i+3]||b>r+24&&b>g+24&&b>g*1.2)continue;
  const index=i/4;
  if(!exposed||exposed((index%32+.5)/32,(Math.floor(index/32)+.5)/32))pixels.set(source.subarray(i,i+4),i);
 }
 return pixels;
}
