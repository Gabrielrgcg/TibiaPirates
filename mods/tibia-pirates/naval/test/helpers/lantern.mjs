import {landFloorHeight} from '../../src/land-surfaces.mjs';
import {LandGeometry,registerLand} from '../../src/land-world.mjs';
import {validateCoastalMap} from '../../src/coastal-map.mjs';
import {createLanternMap} from '../../src/lantern/map.mjs';

/** Portable authority tests use flat fixture collision, never an alternative playable island. */
export function lanternFixture(){
 const width=1296,height=990,revision='a'.repeat(64),parts=[],chunks=[],portals=[];let offset=0;
 for(let x=0;x<width;x+=32)for(let y=0;y<height;y+=32){const w=Math.min(32,width-x),h=Math.min(32,height-y),data=Buffer.from(JSON.stringify({surfaces:[[x,y,w,h,1.205,0,0,0,0,7],[x,y,w,h,landFloorHeight(8),0,0,0,0,8]],solids:[],doors:[]}));parts.push(data);chunks.push([x/32,y/32,offset,data.length]);offset+=data.length;
  const node=(xx,yy)=>xx/32+':'+yy/32+'/7';if(x+32<width)portals.push([node(x,y),node(x+32,y),x+31.7,y+h/2,1.205,x+32.3,y+h/2,1.205]);if(y+32<height)portals.push([node(x,y),node(x,y+32),x+w/2,y+31.7,1.205,x+w/2,y+32.3,1.205]);
 }
 const bytes=Buffer.concat(parts),index={version:1,revision,width,height,size:32,chunks,portals},geometry=new LandGeometry(index,{readChunk:([,,start,size])=>JSON.parse(bytes.subarray(start,start+size))});
 const profile=validateCoastalMap({version:1,id:'fixture-mainland',name:'Fixture',width,height,cellSize:2,rects:[[100,250,170,180,0]],props:[],ports:[{id:'home',name:'Home',x:600,y:150,radius:20,heading:0}],land:{url:'/lantern/coastal-native/mainland/land-index.json',revision}});registerLand(profile,geometry);
 const mainland={profile,landBytes:bytes,lanternLayout:{version:1,sourceBounds:{x1:31956,y1:31571},origin:{x:64,y:926},mainlandOffset:{x:210,y:0}}};return createLanternMap({mainland});
}
