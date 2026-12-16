import {createHash} from 'node:crypto';
import {LandGeometry,registerLand} from '../naval/src/land-world.mjs';
import {landFloorHeight} from '../naval/src/land-surfaces.mjs';
import {compactCoastGrid,validateCoastalMap} from '../naval/src/coastal-map.mjs';

const size=160,z=landFloorHeight(7);
const point=(x,y)=>({x,y,z});
const spawn=point(80.5,79.5);
function terrain(x,y){
 const a=x-80,b=y-80;
 if(Math.abs(a)<2&&b>=-23&&b<=-9)return 4;
 const shore=Math.hypot(a/24,b/17)+.055*Math.sin(.65*a)+.075*Math.sin(.45*b+.31*a);
 if(shore>1)return 0;
 if(shore>.85)return 2;
 if(Math.abs(a)<1.7||Math.abs(b)<1.5||Math.abs(a-10)<1&&b>0)return 3;
 return 1;
}

export function createIsland(){
 const grid=Array.from({length:size},(_,y)=>Array.from({length:size},(_,x)=>terrain(x+.5,y+.5)));
 const rects=compactCoastGrid(grid),revision=createHash('sha256').update(JSON.stringify(rects)).digest('hex');
 const profile=validateCoastalMap({version:1,id:'saltwind',name:'Saltwind Cay',width:size,height:size,cellSize:1,rects,props:[],
  ports:[{id:'bay',name:'Bluewater Bay',x:80,y:30,radius:20,heading:0}],
  land:{url:'/coastal-native/mainland/land-index.json',revision}});
 const chunks=[],sectors=[],portals=[];
 for(let x=0;x<size;x+=32)for(let y=0;y<size;y+=32){
  const surfaces=[];
  for(const [sx,sy,w,h] of rects){
   const left=Math.max(x,sx),bottom=Math.max(y,sy),right=Math.min(x+32,sx+w),top=Math.min(y+32,sy+h);
   if(left<right&&bottom<top)surfaces.push([left,bottom,right-left,top-bottom,z,0,0,0,0,7]);
  }
  chunks.push([x/32,y/32,sectors.length,1]);sectors.push({surfaces,solids:[],doors:[]});
  const node=(a,b)=>a/32+':'+b/32+'/7';
  for(const [dx,dy] of [[32,0],[0,32]]){
   if(x+dx>=size||y+dy>=size)continue;
   for(let k=1;k<32;k++){
    const u=x+(dx||k),v=y+(dy||k);
    if(!grid[v][u]||!grid[v-(dy?1:0)][u-(dx?1:0)])continue;
    portals.push([node(x,y),node(x+dx,y+dy),u-(dx ? .3 : 0),v-(dy ? .3 : 0),z,u+(dx ? .3 : 0),v+(dy ? .3 : 0),z]);break;
   }
  }
 }
 const index={version:1,revision,width:size,height:size,size:32,chunks,portals};
 const geometry=new LandGeometry(index,{readChunk:([,,i])=>sectors[i]});
 registerLand(profile,geometry);
 const npcs=[
  {id:'keeper',name:'Mira',role:'healer',point:point(79,80),text:'I can heal you. Follow the road east to hunt shore vermin, or collect the three brass caches around the cay.'},
  {id:'merchant',name:'Coral',role:'trader',point:point(84,81),text:'I sell food and buy the timber you find in the caches.'}
 ];
 const objects=[[75,77],[65,83],[90,89]].map(([x,y],i)=>({id:'cargo-'+i,name:'Brass cache',kind:'supply',type:'world:timber',count:2,point:point(x,y)}));
 const monsters=[{id:'shore-rat',name:'Shore rat',hp:12,experience:25,looktype:21,speed:105,armor:0,defense:1,hostile:true,attacks:[{type:'melee',interval:2,chance:100,min:1,max:4,range:1.5}],loot:[{type:2148,chance:100000,max:8}],defenses:[],summons:[]}];
 const spawns=[[90,80],[95,82],[70,80],[78,91],[88,72],[66,85]].map(([x,y],i)=>({id:'rat-'+i,type:'shore-rat',...point(x,y),floor:7,respawn:35}));
 return {profile,geometry,index,cities:[{id:'rookgaard',name:'Saltwind Cay',spawn,point:spawn,berth:{x:80,y:49,heading:0}}],berths:[],source:()=>spawn,floorHeight:landFloorHeight,
  content:{npcs,objects},data:{monsters,spawns,spells:[],shop:{buy:{2666:3},sell:{'world:timber':5}}}};
}
