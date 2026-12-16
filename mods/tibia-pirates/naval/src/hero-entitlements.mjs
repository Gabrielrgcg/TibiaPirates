import {PIRATE_HEROES,GHOST_PROFILES,DEFAULT_HERO_ID} from './heroes.mjs';
export const BOSS_HERO_IDS=Object.freeze(GHOST_PROFILES.map(h=>h.id));
export const LOCKED_HERO_IDS=Object.freeze([...PIRATE_HEROES.map(h=>h.id),...BOSS_HERO_IDS]);
export function eligibleHero(id,unlocks=[]){return id===DEFAULT_HERO_ID||LOCKED_HERO_IDS.includes(id)&&unlocks.includes(id);}
export const unlockedHeroes=(unlocks=[])=>[DEFAULT_HERO_ID,...LOCKED_HERO_IDS.filter(id=>unlocks.includes(id))];
