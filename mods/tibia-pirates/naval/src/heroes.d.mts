export interface PirateHero {id:string;name:string;role:string;hp:number;speed:number;reloadTime:number;repairSpeed:number;rowForce:number;knockback:number;trait:string;description:string;appearance?:string}
export const HEROES:readonly PirateHero[];
export const PIRATE_HEROES:readonly PirateHero[];
export const DEFAULT_HERO_ID:string;
export function heroById(id:string):PirateHero;
export function validHeroId(id:unknown):boolean;
