import {landFloorHeight} from '../naval/src/land-surfaces.mjs';
import {LandWorld} from '../naval/src/land-world.mjs';
import {mechanismGeometry} from '../naval/src/land-mechanisms.mjs';

// TFS items.xml durations for the transformed shovel grounds, in seconds.
const decaySeconds=new Map([[468,60],[481,300],[483,300],[7932,600]]);

/** Per-world overlays leave the shared, revisioned geometry immutable. */
export class WorldMechanisms{
 constructor(base,store,atlas,now=()=>Date.now()/1000){
  this.base=base;this.store=store;this.atlas=atlas;this.now=now;
  const bank=atlas.source({x:32102,y:32205,z:8});
  this.bridgeTiles=[-2,-1].map(dx=>[bank.x+dx-.5,bank.y-.5,1,1,bank.z]);
  this.state=store.object('mechanisms')??{id:'mechanisms',revision:0,bridge:false,holes:[],keys:[]};
  this.state.closesAt??={};this.shovelTiles=new Map();let migrated=false;
  for(const m of atlas.data?.mechanisms??[]){
   if(m.kind!=='shovel')continue;
   this.shovelTiles.set([Math.floor(m.point.x),Math.floor(m.point.y),m.floor].join(':'),m.id);
   if(this.state.holes.includes(m.id)&&this.state.closesAt[m.id]===undefined&&decaySeconds.has(m.type)){
    this.state.closesAt[m.id]=now()+decaySeconds.get(m.type);migrated=true;
   }
  }
  // A two-way ladder can have plain paving over its shaft and a separate upper landing.
  const lids=new Set((atlas.data?.mechanisms??[]).filter(m=>m.kind==='shovel'||m.kind==='pick').map(m=>[Math.floor(m.point.x),Math.floor(m.point.y),m.floor].join(':')));
  for(const p of base.index.passages??[])if(p[9]==='descend')lids.add([Math.floor(p[1]),Math.floor(p[2]),p[4]].join(':'));
  this.ladderMouths=[];
  for(const p of base.index.passages??[]){
   if(p[9]!=='ladder'||p[10]||p[8]!==p[4]-1)continue;
   const x=Math.floor(p[1]),y=Math.floor(p[2]),key=[x,y,p[8]].join(':');
   if(base.holes?.has(key)||base.grates?.has(key)||lids.has(key)||x===Math.floor(p[5])&&y===Math.floor(p[6]))continue;
   this.ladderMouths.push([x,y,1,1,landFloorHeight(p[8])]);
  }
  if(migrated)this.commit();
  this.nextClose=Math.min(...Object.values(this.state.closesAt));this.expire();
  this.geometry=mechanismGeometry(base,()=>this.snapshot());
 }
 bridgeSurfaces(){return this.state.bridge?this.bridgeTiles.map((tile,i)=>({id:'mechanism:bridge/'+i,r:[...tile,0,0,0,0,8]})):[];}
 toggleBridge(occupants){const surfaces=this.bridgeSurfaces();if(this.state.bridge&&occupants.some(p=>surfaces.some(s=>Math.abs(p.z-s.r[4])<1.5&&p.x>s.r[0]-.2&&p.x<s.r[0]+1.2&&p.y>s.r[1]-.2&&p.y<s.r[1]+1.2)))throw Error('The bridge is occupied.');this.state.bridge=!this.state.bridge;this.commit();}
 dig(id){
  const hole=this.atlas.data?.mechanisms?.find(m=>m.id===id&&['shovel','pick'].includes(m.kind));
  if(!hole)throw Error('This is not a verified shovel hole.');
  if(this.state.holes.includes(id))return false;
  if(this.state.holes.length+this.bridgeTiles.length+this.ladderMouths.length>=512)throw Error('Too many open holes.');
  if(hole.kind==='shovel'&&decaySeconds.has(hole.type)){
   const end=this.now()+decaySeconds.get(hole.type);this.state.closesAt[id]=end;this.nextClose=Math.min(this.nextClose,end);
  }
  this.state.holes.push(id);this.commit();return true;
 }
 expire(){
  if(this.nextClose===Infinity)return false;
  const now=this.now();if(now<this.nextClose)return false;
  this.state.holes=this.state.holes.filter(id=>{
   if(!(this.state.closesAt[id]<=now))return true;
   delete this.state.closesAt[id];return false;
  });
  this.nextClose=Math.min(...Object.values(this.state.closesAt));this.commit();return true;
 }
 unlock(id,key){const door=this.atlas.data?.mechanisms?.find(m=>m.id===id&&m.kind==='key-door');if(!door||door.actionId===101||door.actionId!==key?.actionId)throw Error('The key does not match this ordinary locked door.');if(!this.state.keys.includes(id)){this.state.keys.push(id);this.commit();}}
 commit(){this.state.revision++;this.store.putObject('mechanisms',this.state);}
 attach(){const world=new LandWorld(this.geometry,{walkShoreBanks:true}),original=world.useDoor.bind(world);world.useDoor=(id,p,occupants,time)=>{const result=original(id,p,occupants,time,{key:this.state.keys.includes(id)});if(result.ok)this.store.putObject('doors',{id:'doors',...world.doorState()});return result;};const state=this.store.object('doors');if(state)world.applyDoors(state);return world;}
 snapshot(){if(this.snapshotRevision===this.state.revision)return this.cachedSnapshot;const bridge=this.bridgeTiles,holes=this.state.holes.map(id=>this.atlas.data?.mechanisms?.find(m=>m.id===id&&['shovel','pick'].includes(m.kind))).filter(Boolean).map(m=>[m.point.x-.5,m.point.y-.5,1,1,m.point.z]);const visuals=this.state.holes.map(id=>this.atlas.data?.mechanisms?.find(m=>m.id===id)).filter(Boolean).map(m=>({id:m.id,kind:'hole',point:m.point,art:this.store.catalogue.items.get(String(m.opened))?.art}));if(this.state.bridge)for(const [i,r]of bridge.entries())visuals.push({id:'bridge/'+i,kind:'bridge',point:{x:r[0]+.5,y:r[1]+.5,z:r[4]},art:this.store.catalogue.items.get('1284')?.art});this.snapshotRevision=this.state.revision;return this.cachedSnapshot={revision:this.state.revision,bridge:this.state.bridge,surfaces:this.bridgeSurfaces(),holes:[...this.state.holes],keys:[...this.state.keys],visuals,passages:this.state.holes.map(id=>this.atlas.data?.mechanisms?.find(m=>m.id===id)).filter(Boolean).map(m=>['passage:'+Math.floor(m.point.x)+':'+Math.floor(m.point.y)+':'+m.floor,m.point.x,m.point.y,m.point.z,m.floor,m.point.x,m.point.y,landFloorHeight(m.floor+1),m.floor+1,'descend',0]),voids:[...bridge,...holes,...this.ladderMouths]};}
}
