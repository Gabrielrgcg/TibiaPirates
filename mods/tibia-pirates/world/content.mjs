export const QUESTS=Object.freeze([
 {id:'rapier',name:'The Rapier',description:'Explore the sewers, operate the drawbridge and recover the rapier from the chest. Return to Amber.'},
 {id:'honey',name:'Honey Flower',description:"Buy a rope, climb the wasp tower and bring its honey flower to Lee’Delle."},
 {id:'chart',name:'A course for Thais',description:'Read the southern shore marker, northern road marker and eastern lookout. Reconstruct the chart with Mara.'},
 {id:'voyage',name:'Your first vessel',description:'Gather 10 timber, 4 iron fittings, 6 sailcloth, 4 rope and 2 bread. Build at Mara’s yard. Sail to Thais or practice helm, sails, anchor and repair in the bay.'},
]);
const source=(x,y,z=7)=>({x,y,z});
export function worldContent(atlas,land){
 if(atlas.content)return atlas.content;
 const connected=new Map(),geometry=land.geometry;
 const reachable=p=>{if(!geometry.regionIndex?.size)return null;const city=[...atlas.cities].sort((a,b)=>Math.hypot(a.point.x-p.x,a.point.y-p.y)-Math.hypot(b.point.x-p.x,b.point.y-p.y))[0],root=city.spawn??city.point,key=geometry.nodeAt(root,7);if(!connected.has(key)){const seen=new Set([key]),queue=[key];for(let i=0;i<queue.length&&i<16384;i++)for(const edge of geometry.portals.get(queue[i])??[])if(!seen.has(edge.node)){seen.add(edge.node);queue.push(edge.node);}connected.set(key,seen);}return connected.get(key);};
 const point=(s,radius=3)=>{const p=atlas.source(s),allowed=reachable(p),candidates=[];for(let x=-radius;x<=radius;x+=.5)for(let y=-radius;y<=radius;y+=.5){const q={x:p.x+x,y:p.y+y,z:p.z},support=land.support(q,{rise:.3,drop:1});if(support&&land.clearance({...q,z:support.z})&&(!allowed||allowed.has(geometry.nodeAt(q,support.floor))))candidates.push({...q,z:support.z,d:Math.hypot(x,y)});}const q=candidates.sort((a,b)=>a.d-b.d)[0];if(!q)throw Error('No reachable native ground for content at '+JSON.stringify(s));return {x:q.x,y:q.y,z:q.z};};
 const npcs=[
  {id:'healer-rook',name:'Brother Halwin',role:'healer',looktype:57,source:source(32095,32218),text:'Welcome. I can heal your wounds and poison here. Speak to Amber about the sewers, and Lee’Delle about the wasp tower. Mara can help you leave by sea.'},
  {id:'amber',name:'Amber',role:'quest',looktype:136,source:source(32104,32198),text:'There is a rapier in the old sewer chest. The two levers operate its drawbridge. Bring news of your discovery; the blade is yours to keep.'},
  {id:'lee-delle',name:'Lee’Delle',role:'trader',looktype:136,source:source(32024,32195),text:'Bring me a honey flower from the wasp tower. You will need a rope. I offer studded legs, sailcloth and gold for the journey.'},
  {id:'riona',name:'Riona',role:'trader',looktype:136,source:source(32098,32206),text:'I buy equipment and sell food, tools and potions. Boat supplies are always available here. Hunt rats for coin if you lose your supplies.'},
  {id:'instructor-rook',name:'Willie',role:'instructor',looktype:128,source:source(32095,32191),text:'Your skills improve through use. Equip a weapon, choose a creature in Battle and attack. A shield trains by blocking attacks. You may learn any spell when you meet its requirements.'},
  {id:'mara',name:'Mara Reed',role:'shipyard',looktype:136,point:atlas.cities[0].point,text:'We need timber, iron fittings, sailcloth, rope, provisions and a chart. Finish the Rapier and Honey Flower journeys. Deliver supplies to me in stages if your backpack is full. Your preparation decides when you leave.'},
 ];
 for(const c of atlas.cities.slice(1))for(const [index,role]of ['healer','trader','bank','depot','instructor',...(c.berth?['shipyard']:[]),'games'].entries()){
  const sourcePoint={x:atlas.layout.sourceBounds.x1+c.point.x-atlas.layout.origin.x-.5+index%3*2,y:atlas.layout.sourceBounds.y1+atlas.layout.origin.y-c.point.y-.5+Math.floor(index/3)*2,z:7};
  npcs.push({id:c.id+'-'+role,name:({healer:'Temple healer',trader:'Provisioner',bank:'Banker',depot:'Depot keeper',instructor:'Spell instructor',shipyard:'Shipwright',games:'Games keeper'})[role]+' · '+c.name,role,looktype:index%2?136:128,source:sourcePoint,city:c.id,text:role==='games'?'Arcade, Naval PvP and Fishing have their own profiles, currencies and rules. Your world character waits safely here.':'Welcome to '+c.name+'. How may I help you?'});
 }
 for(const n of npcs){n.point??=point(n.source,6);n.city??='rookgaard';}
 const objects=[
  {id:'willie-spellbook',name:'Willie’s annotated spellbook',kind:'spellbook',spellId:'light',source:source(32095,32191),type:1955},
  {id:'rapier-chest',name:'Old sewer chest',kind:'chest',quest:'rapier',source:source(32099,32198,9),type:2384},
  {id:'honey-flower',name:'Honey flower',kind:'chest',quest:'honey',source:source(32005,32139,3),type:'world:honey-flower'},
  {id:'bridge-west',name:'Drawbridge lever',kind:'lever',source:source(32098,32204,8),mechanism:'sewer-bridge'},
  {id:'bridge-east',name:'Drawbridge lever',kind:'lever',source:source(32104,32204,8),mechanism:'sewer-bridge'},
  {id:'shore-mark',name:'Southern shore marker',kind:'chart',source:source(32082,32238)},
  {id:'north-mark',name:'Northern road marker',kind:'chart',source:source(32103,32146)},
  {id:'lookout',name:'Eastern lookout',kind:'chart',source:source(32165,32183)},
  {id:'timber-beach',name:'Sound driftwood',kind:'supply',source:source(32110,32249),type:'world:timber',count:4},
  {id:'timber-west',name:'Fallen timber',kind:'supply',source:source(32074,32180),type:'world:timber',count:4},
  {id:'timber-east',name:'Shore salvage',kind:'supply',source:source(32164,32183),type:'world:timber',count:2},
  {id:'fittings-cache',name:'Abandoned fittings',kind:'supply',source:source(32092,32202,8),type:'world:fitting',count:4},
 ];
 for(const o of objects)o.point=['chart','supply','spellbook'].includes(o.kind)?point(o.source,8):atlas.source(o.source);
 for(const m of atlas.data?.mechanisms??[])if(['shovel','pick','key','native-chest'].includes(m.kind))objects.push({...m,name:({shovel:'Diggable hole',pick:'Cracked rock',key:'Key','native-chest':'Quest container'})[m.kind]});
 return {npcs,objects,point};
}
