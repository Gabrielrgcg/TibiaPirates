// Original LigAse Surface Creator solids; 32 units/metre, resting waterline Z=0.
const rgba=(r,g,b)=>(0xff000000|b<<16|g<<8|r)>>>0;
const ice={deep:rgba(49,113,153),blue:rgba(106,179,206),face:rgba(165,219,233),light:rgba(220,243,246),snow:rgba(244,252,250)};
function iceberg(index){
  const parts=[],add=(kind,name,x,y,z,sx,sy,sz,color,rx=0,ry=0,rz=0)=>parts.push({id:`ice-${index}-${parts.length}`,kind,name,group:'iceberg',x,y,z,sx,sy,sz,color,rx,ry,rz});
  add('Sphere','Deep submerged ice keel',0,0,-59,82,62,142,ice.deep);
  add('Sphere','Translucent waterline shoulder',0,0,-18,88,66,70,ice.blue);
  const crowns=[
    [[-12,0,13,42,39,49,-13],[15,3,4,33,31,35,20]],
    [[-15,2,8,33,36,40,-22],[7,-2,21,30,29,65,14]],
    [[-21,1,15,24,35,55,-12],[16,4,19,26,31,63,16],[0,-3,1,32,36,30,0]],
    [[-7,0,3,65,42,28,5],[9,3,21,37,31,39,-18]],
    [[-18,-3,6,29,35,41,24],[6,2,25,31,35,67,-16],[28,2,3,19,30,28,12]],
  ][index-1];
  for(const [n,[x,y,z,sx,sy,sz,tilt]]of crowns.entries()){
    add('Cube','Fractured glacial face',x,y,z,sx,sy,sz,n%2?ice.face:ice.light,0,tilt,(index-3)*8);
    add('Cube','Snow-covered broken crown',x,y,z+sz*.42,sx*.84,sy*.86,4,ice.snow,0,tilt,(index-3)*8);
    add('Cube','Blue compression seam',x,y-sy*.5-.3,z-3,sx*.65,1,2,ice.blue,0,tilt,(index-3)*8);
  }
  return {width:320,height:320,options:{camera:'Tibia oblique',axis:'Z',x:160,y:160,rx:0,ry:0,rz:0,scale:1,shade:36,outline:true,frameCount:1,resultName:`Floating iceberg ${index}`},
    scene:{version:2,parts,mirrors:[],groups:[{id:'iceberg',name:'Floating ice',pivot:{x:0,y:0,z:0}}]}};
}
function flatIce(index){
  const parts=[],add=(name,x,y,z,sx,sy,sz,color,rz=0)=>parts.push({id:`plate-${index}-${parts.length}`,kind:'Cube',name,group:'iceberg',x,y,z,sx,sy,sz,color,rx:0,ry:0,rz});
  if(index===1){
    add('Flat blue plate',0,0,0,64,44,6,ice.blue);
    add('Snowy level surface',0,0,2.8,59,39,1,ice.snow);
    add('Compressed ice seam',-8,0,3.2,1.5,38,.5,ice.face);
  }else if(index===2){
    for(const [x,y,length,width,rz]of [[-22,0,36,35,-10],[3,0,35,48,0],[25,1,30,31,13]]){
      add('Broken plate edge',x,y,0,length,width,8,ice.blue,rz);
      add('Level white cap',x,y,3.7,length*.92,width*.88,.8,ice.light,rz);
    }
  }else{
    add('Long horizontal ice sheet',0,0,0,128,24,9,ice.blue);
    for(const x of [-42,0,42])add('Snow-covered path slab',x,0,4.3,39,22,1,ice.snow);
    for(const x of [-21,21])add('Transverse glacial seam',x,0,4.5,1.4,23,.6,ice.face);
  }
  return {width:320,height:320,options:{camera:'Tibia oblique',axis:'Z',x:160,y:160,rx:0,ry:0,rz:0,scale:1,shade:36,outline:true,frameCount:1,resultName:index<3?`Floating ice plate ${index}`:'Horizontal ice path'},
    scene:{version:2,parts,mirrors:[],groups:[{id:'iceberg',name:'Floating ice',pivot:{x:0,y:0,z:0}}]}};
}
export const icebergShapes={...Object.fromEntries(Array.from({length:5},(_,i)=>[`iceberg-${i+1}`,iceberg(i+1)])),
  'ice-plate-1':flatIce(1),'ice-plate-2':flatIce(2),'ice-path-1':flatIce(3)};
