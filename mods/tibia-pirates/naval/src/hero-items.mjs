import {heroKit} from './hero-loadout.mjs';
import {cardForSpecies} from './marine-cards.mjs';
export function heroItems(heroId,loadout){
 const kit=heroKit(heroId),item=loadout?.itemId??loadout?.items?.[0]??'hammer',card=cardForSpecies(loadout?.cardId);
 return [{slot:1,id:kit.weapon,label:kit.skill==='slash'?'Drawn Slash':kit.skill==='bullet-rain'?'Bullet Rain':kit.skill==='rush'?'Pick Rush':'Heavy Shockwave'},
 {slot:2,id:card?'card':null,label:card?.name??'No card equipped'},
 {slot:3,id:item,label:item==='net'?'Net':item==='glasses'?'Navigator glasses':'Repair hammer'}];
}
export function equipmentPartSlot(name=''){
 // Render-mask groups are independent of the three action slots. The animated pistol replaces its painted mesh.
 if(/pistol|flintlock|crossbow/i.test(name))return 2;
 if(/blade (grip|guard)|silver blade|pick (shaft|head|hook)/i.test(name))return 1;
 return 0;
}
export function selectedItemSlot(value,heroId,loadout){return [1,2,3].includes(value)&&heroItems(heroId,loadout)[value-1].id?value:1;}
