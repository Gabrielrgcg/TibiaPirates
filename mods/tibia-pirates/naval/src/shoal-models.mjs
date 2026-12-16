// Original Surface Creator recipes. Units: 32 per metre; Z=0 is the resting waterline.
const rgba=(r,g,b)=>(0xff000000|b<<16|g<<8|r)>>>0;
const stone=[rgba(65,81,83),rgba(91,106,105),rgba(118,132,121),rgba(48,67,69)];
const reef=[rgba(208,103,89),rgba(207,155,88),rgba(137,103,162),rgba(80,151,141),rgba(178,113,137)];
function recipe(kind,index){
  const parts=[],add=(type,name,x,y,z,sx,sy,sz,color,rx=0,ry=0,rz=0)=>parts.push({id:`${kind}-${index}-${parts.length}`,kind:type,name,group:kind,x,y,z,sx,sy,sz,color,rx,ry,rz});
  // Broad, flat submerged foundations are also the navigational collision footprint.
  add('Sphere','Submerged limestone shelf',0,0,-17,64,48,30,stone[3]);
  if(kind==='rock'){
    const forms=[
      [[-10,0,3,32,32,43,0],[13,3,-1,27,29,27,14]],
      [[-14,-4,0,20,32,35,-9],[7,4,19,24,25,65,12]],
      [[-15,2,5,23,28,46,-14],[13,-3,8,22,27,53,13],[0,5,-2,24,30,28,0]],
      [[-6,0,0,43,34,29,5],[5,3,14,30,24,35,-8]],
      [[-15,-2,11,20,27,60,7],[11,2,0,30,30,32,-10],[4,0,23,16,19,43,14]],
    ][index-1];
    for(const [n,[x,y,z,sx,sy,sz,tilt]]of forms.entries()){
      add('Cube','Fractured basalt face',x,y,z,sx,sy,sz,stone[n%3],0,tilt,(index-3)*7);
      add('Cube','Salt-weathered crown',x,y,z+sz*.4,sx*.8,sy*.8,3,stone[2],0,tilt,(index-3)*7);
    }
    for(let n=0;n<3;n++)add('Sphere','Waterline algae',-23+n*20,-21,-1,14,5,6,rgba(63,112,91));
  }else{
    add('Sphere','Living reef mound',0,0,-4,56,40,27,reef[(index+2)%5]);
    for(let n=0;n<4;n++){
      const x=-19+n*12,y=((n+index)%3-1)*10,height=24+((n*7+index*11)%27);
      add('Cylinder','Coral stem',x,y,height*.35,7,7,height,reef[index-1],0,(n-1.5)*9,index*13);
      for(const side of [-1,1]){
        add('Cylinder','Forked coral branch',x+side*5,y,height*.65,5,5,height*.6,reef[index-1],side*12,side*36,index*9);
        add('Sphere','Pale coral tip',x+side*10,y,height*.9,6,6,7,rgba(231,189,157));
      }
    }
    if(index%2===0)for(let n=0;n<3;n++)add('Sphere','Plate coral',n*14-12,8,6+n*9,27-n*4,24-n*3,5,reef[(index+n)%5]);
  }
  return {width:256,height:256,options:{camera:'Tibia oblique',axis:'Z',x:128,y:160,rx:0,ry:0,rz:0,scale:1,shade:36,outline:true,frameCount:1,resultName:`${kind} ${index}`},
    scene:{version:2,parts,mirrors:[],groups:[{id:kind,name:kind,pivot:{x:0,y:0,z:0}}]}};
}
export const shoalModels=Object.fromEntries(['rock','coral'].flatMap(kind=>Array.from({length:5},(_,i)=>[`${kind}-${i+1}`,recipe(kind,i+1)])));
