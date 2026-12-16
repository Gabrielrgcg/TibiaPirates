/** Authored trunnion and bore coordinates, in the source recipes' 32 pixels/metre. */
import {MORTAR} from './weapon-profile.mjs';
const mortarScale=MORTAR.sourceScale*32;
const geometry={
 'pirate-heavy-mortar':{pivot:{x:0,y:0,z:41*mortarScale},muzzle:{x:6.466*mortarScale,y:0,z:73.42*mortarScale},restPitch:MORTAR.restPitch},
 'cannon-small':{pivot:{x:-.904375,y:.0078125,z:14.72390625},muzzle:{x:17.955625,y:.0078125,z:16.56390625},moving:/barrel|muzzle|bore|breech|cascabel|sight|vent|reinforce|chase|knob/i},
 'cannon-large':{pivot:{x:-1.334375,y:.0078125,z:21.60390625},muzzle:{x:26.340625,y:.0078125,z:24.30390625},moving:/barrel|muzzle|bore|breech|cascabel|sight|vent|reinforce|chase|knob/i},
 'cannon-piercing':{pivot:{x:-2,y:0,z:16},muzzle:{x:30.5,y:0,z:17},moving:/barrel|muzzle|bore|breech|sight|reinforce/i},
 'harpoon-large':{pivot:{x:-3.944375,y:.0078125,z:21.12390625},muzzle:{x:33.3,y:.0078125,z:27.72390625},moving:/stock|guide|bow|spear|shaft|socket|trigger|grip|harpoon tether/i}
};
geometry['harpoon-small']={pivot:{x:-2.624375,y:.0078125,z:14.08390625},muzzle:{x:21.905625,y:.0078125,z:18.48390625},moving:geometry['harpoon-large'].moving};
export function weaponGeometry(kind){return geometry[kind];}
export function pitchedPoint(p,pivot,pitch){const c=Math.cos(pitch),s=Math.sin(pitch),x=p.x-pivot.x,z=p.z-pivot.z;return {x:pivot.x+c*x-s*z,y:p.y,z:pivot.z+s*x+c*z};}
export function weaponModelAtPitch(model,kind,pitch){
 const spec=geometry[kind];if(!spec||!pitch)return model;
 return {...model,scene:{...model.scene,parts:model.scene.parts.map(p=>{
  if(!spec.moving.test(p.name))return p;
  const r=Math.PI/180,ax=(p.rx??0)*r,ay=(p.ry??0)*r,az=(p.rz??0)*r,c=Math.cos(pitch),s=Math.sin(pitch);
  const cx=Math.cos(ax),sx=Math.sin(ax),cy=Math.cos(ay),sy=Math.sin(ay),cz=Math.cos(az),sz=Math.sin(az);
  const m00=c*cz*cy+s*sy,m10=sz*cy,m20=s*cz*cy-c*sy;
  const m21=s*(cz*sy*sx-sz*cx)+c*cy*sx,m22=s*(cz*sy*cx+sz*sx)+c*cy*cx;
  return {...p,...pitchedPoint(p,spec.pivot,pitch),rx:Math.atan2(m21,m22)/r,ry:Math.asin(Math.max(-1,Math.min(1,-m20)))/r,rz:Math.atan2(m10,m00)/r};
 })}};
}
