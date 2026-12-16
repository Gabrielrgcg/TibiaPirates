import {canReachObject} from './interaction.mjs';
import {objectById,TUNING} from './naval-core.mjs';
import {componentOperational} from './component-damage.mjs';
import {heroById} from './heroes.mjs';
import {projectileLaunch,aimWeapon} from './weapon-ballistics.mjs';
import {MORTAR} from './weapon-profile.mjs';

export function fireArtillery(world,ship,weapon,actor,kind){
 if(!actor||actor.dead||actor.krakenMotion||actor.krakenGrab||actor.team!==ship.team||actor.stationId!==weapon.id||!canReachObject(actor,objectById(weapon.id,ship))||!weapon.loaded||!componentOperational(ship,weapon.id,kind)||ship.phase!=='sailing'||world.phase!=='live'||world.projectiles.length>=120)return false;
 const mortar=kind==='mortar';weapon.loaded=false;weapon.reloadProgress=0;weapon.cooldown=(mortar?MORTAR.reload:TUNING.cannonCooldown)*heroById(actor.heroId).reloadTime;
 const launch=projectileLaunch(world,ship,weapon,kind,actor.input);
 world.projectiles.push({id:kind+'-'+ ++world.serial,kind,shotType:mortar?'explosive':weapon.shotType??'explosive',team:ship.team,...launch,damage:mortar?MORTAR.damage:TUNING.cannonDamage});
 world.effect('muzzle',launch.x,launch.y,ship.team,.6);world.effects.at(-1).z=launch.z;world.emit(kind,{team:ship.team,weaponId:weapon.id,cannonId:weapon.id,actor:actor.id,x:launch.x,y:launch.y,z:launch.z});return true;
}
export function stepArtillery(world,ship,crew,controls,dt){
 for(const [kind,weapons]of [['cannon',ship.cannons],['mortar',ship.mortars??[]]])for(const weapon of weapons){
  weapon.reloading=false;const actor=crew.find(a=>a.stationId===weapon.id&&!a.dead);if(!actor)continue;const input=controls.get(actor.id);
  aimWeapon(world,ship,weapon,kind,input);actor.facing=ship.heading+(weapon.rotation??0)+weapon.yaw;world.reloadWeapon(ship,weapon,actor,dt,input.reload);
  if(input.fire&&!input.reload)fireArtillery(world,ship,weapon,actor,kind);
 }
}
