import {GHOST_PROFILES} from './heroes.mjs';
import {cardForSpecies} from './marine-cards.mjs';
export const MAX_NET_CHARGES=10;
export const UTILITIES=Object.freeze(['net','hammer','glasses']);
const kits={corsair:{weapon:'sword',skill:'slash',cooldown:20},quartermaster:{weapon:'sword',skill:'slash',cooldown:20},buccaneer:{weapon:'pistol',skill:'bullet-rain',cooldown:30},cutthroat:{weapon:'punch',skill:'shockwave',cooldown:20},marauder:{weapon:'pick',skill:'rush',cooldown:18}};
export const heroKit=id=>kits[GHOST_PROFILES.find(g=>g.id===id)?.base??id]??kits.corsair;
export function validateHeroLoadout(value={},owned=[]){
 const cardId=value.cardId??null,itemId=value.itemId??'hammer';
 if(!UTILITIES.includes(itemId))throw Error('Choose one utility: net, hammer or glasses.');
 if(cardId!==null&&(!cardForSpecies(cardId)||!owned.includes(cardId)))throw Error('That marine card is not owned.');
 return {cardId,itemId};
}
export const equippedUtility=a=>a.heroLoadout?.itemId??a.loadout?.items?.[0]??'hammer';
export const equippedCard=a=>cardForSpecies(a.heroLoadout?.cardId??a.loadout?.cardId);
export function initializeHero(a){a.heroLoadout??={cardId:a.loadout?.cardId??null,itemId:a.loadout?.items?.[0]??'hammer'};a.abilities??={innateAt:0,cardAt:0,netCharges:MAX_NET_CHARGES,buffs:[],extraJump:false};return a.abilities;}
