import {RENDER_DISTANCE} from './view-distance.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import {NET,netPreviewPaths} from './net-trajectory.mjs';

export function drawNetPreview(view,preview){
 if(!preview)return;const ctx=view.ctx;ctx.save();ctx.strokeStyle=preview.landing?'#f3d28d':'#e9a477';ctx.lineWidth=1.5;ctx.shadowColor='#061b25';ctx.shadowBlur=3;
 for(const path of netPreviewPaths(preview,preview.seaLevel)){ctx.setLineDash(path.kind==='arc'?[4,5]:[]);ctx.beginPath();path.points.forEach((p,i)=>{const q=view.project(p.x,p.y,p.z);ctx[i?'lineTo':'moveTo'](q.x,q.y);});if(path.kind==='area'){ctx.closePath();ctx.fillStyle='#f3d28d26';ctx.fill();}ctx.stroke();}
 if(preview.landing){const p=view.project(preview.landing.x,preview.landing.y,preview.landing.z+.08);ctx.setLineDash([]);ctx.beginPath();ctx.moveTo(p.x-4,p.y);ctx.lineTo(p.x+4,p.y);ctx.moveTo(p.x,p.y-4);ctx.lineTo(p.x,p.y+4);ctx.stroke();ctx.fillStyle='#ffe4ad';ctx.font='600 10px system-ui';ctx.textAlign='center';ctx.fillText('Click · Throw net',p.x,p.y+20);}
 ctx.restore();
}

export function heroEffectPaths(state,seatId){
 const fx=state.heroEffects??{},paths=[];
 for(const p of fx.projectiles??[]){let points;
  if(p.kind==='slash')points=p.stroke.map(q=>({x:p.x+p.right.x*q.x+p.up.x*q.y,y:p.y+p.right.y*q.x+p.up.y*q.y,z:p.z+p.right.z*q.x+p.up.z*q.y}));
  else if(p.kind==='rain-drop')points=[{x:p.x,y:p.y,z:p.z},{x:p.x,y:p.y,z:p.z+1.5}];
  else points=Array.from({length:17},(_,i)=>({x:p.x+Math.cos(i*Math.PI/8)*NET.radius,y:p.y+Math.sin(i*Math.PI/8)*NET.radius,z:p.z+Math.sin(i*Math.PI/4)*.25}));
  paths.push({id:p.id,color:p.kind==='net'?'#dcc18a':p.kind==='rain-drop'?'#ffc568':'#9ff6ff',points});
 }
 for(const b of fx.barrages??[])paths.push({id:b.id,color:'#ffc568',points:Array.from({length:33},(_,i)=>({x:b.point.x+Math.cos(i*Math.PI/16)*8,y:b.point.y+Math.sin(i*Math.PI/16)*8,z:b.point.z+.08}))});
 for(const g of fx.gales??[])paths.push({id:'gale:'+g.team,color:'#d8f6ff',points:Array.from({length:20},(_,i)=>({x:g.point.x+g.direction.x*i+Math.sin(i)*g.direction.y,y:g.point.y+g.direction.y*i-Math.sin(i)*g.direction.x,z:g.point.z+.3}))});
 const player=state.crew?.find(a=>a.id===seatId);if(player?.abilities?.buffs.some(b=>b.type==='senses'&&b.until>state.time))for(const target of state.crew.filter(a=>a.team!==player.team&&!a.dead)){const ship=state.ships.find(s=>s.team===target.team),p=target.worldPosition??{x:ship.x+target.local.x*Math.cos(ship.heading)-target.local.y*Math.sin(ship.heading),y:ship.y+target.local.x*Math.sin(ship.heading)+target.local.y*Math.cos(ship.heading),z:target.z};paths.push({id:'sense:'+target.id,color:'#ffd783',points:Array.from({length:17},(_,i)=>({x:p.x+Math.cos(i*Math.PI/8)*.7,y:p.y+Math.sin(i*Math.PI/8)*.7,z:p.z+.1}))});}
 if(player?.abilities?.buffs.some(b=>b.type==='senses'&&b.until>state.time)){const ship=state.ships.find(s=>s.team===player.team),origin=player.worldPosition??{x:ship.x+player.local.x*Math.cos(ship.heading)-player.local.y*Math.sin(ship.heading),y:ship.y+player.local.x*Math.sin(ship.heading)+player.local.y*Math.cos(ship.heading)};for(const c of state.creatures??[])if(c.hp>0&&Math.hypot(c.x-origin.x,c.y-origin.y)<30)paths.push({id:'sense:'+c.id,color:'#ffd783',points:Array.from({length:17},(_,i)=>({x:c.x+Math.cos(i*Math.PI/8)*Math.min(8,c.length/2),y:c.y+Math.sin(i*Math.PI/8)*Math.min(8,c.length/2),z:Math.max(0,c.z)+.05}))});}
 return paths;
}
export function drawHeroEffects(view,state,items){for(const path of heroEffectPaths(state,view.selected)){const middle=path.points[Math.floor(path.points.length/2)];items.push({depth:view.project(middle.x,middle.y).y+4,draw:()=>{const ctx=view.ctx;ctx.save();ctx.strokeStyle=path.color;ctx.lineWidth=3;ctx.shadowColor=path.color;ctx.shadowBlur=8;ctx.beginPath();path.points.forEach((p,i)=>{const q=view.project(p.x,p.y,p.z);ctx[i?'lineTo':'moveTo'](q.x,q.y);});ctx.stroke();ctx.restore();}});}}
export class HeroEffects3D{
 constructor(scene){this.scene=scene;this.lines=new Map();}
 update(state,seatId,eye){const seen=new Set();for(const path of heroEffectPaths(state,seatId)){if(eye&&path.points.every(p=>Math.hypot(p.x-eye.x,p.y+eye.z)>RENDER_DISTANCE.far))continue;seen.add(path.id);let line=this.lines.get(path.id);if(!line){line=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:path.color,transparent:true,opacity:.95}));line.geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(path.points.length*3),3));this.lines.set(path.id,line);this.scene.add(line);}const position=line.geometry.getAttribute('position');path.points.forEach((p,i)=>position.setXYZ(i,p.x,p.z,-p.y));position.needsUpdate=true;line.geometry.computeBoundingSphere();}
  for(const [id,line]of this.lines)if(!seen.has(id)){line.removeFromParent();line.geometry.dispose();line.material.dispose();this.lines.delete(id);}
 }
 dispose(){for(const line of this.lines.values()){line.removeFromParent();line.geometry.dispose();line.material.dispose();}this.lines.clear();}
}
