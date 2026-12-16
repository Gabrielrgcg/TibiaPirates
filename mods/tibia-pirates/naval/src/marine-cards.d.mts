export interface MarineCard {readonly id:string;readonly speciesId:string;readonly species:string;readonly name:string;readonly rarity:'rare'|'epic'|'legendary';readonly effect:string;readonly description:string;readonly cooldown:number;readonly duration:number;readonly passive:boolean}
export const MARINE_CARDS:readonly MarineCard[];
export const CARD_DROP:Readonly<Record<'rare'|'epic'|'legendary',number>>;
export function cardForSpecies(id:string):MarineCard|undefined;
