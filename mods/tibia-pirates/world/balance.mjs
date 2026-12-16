import {expForLevel} from './rules.mjs';
export {expForLevel};
export const WORLD_BALANCE=Object.freeze({version:2,charactersPerAccount:4,players:25,tickRate:30,viewDistance:80,combatLock:60,
 start:{level:1,experience:0,hp:150,mana:0,capacity:400,soul:100},gains:{hp:5,mana:5,capacity:10},
 skillMultipliers:Object.freeze({fist:1.5,club:2,sword:2,axe:2,distance:2,shielding:1.5,fishing:1.1}),magicMultiplier:4,attackSeconds:2,corpseSeconds:1200,foodSeconds:1200});
export const SKILL_NAMES=Object.freeze(['fist','club','sword','axe','distance','shielding','fishing']);
export const SKILL_BASE=Object.freeze({fist:50,club:50,sword:50,axe:50,distance:30,shielding:100,fishing:20});
export function skillRequirement(skill,level){return Math.floor(SKILL_BASE[skill]*WORLD_BALANCE.skillMultipliers[skill]**(level-11));}
export function addExperience(character,amount){
 if(!Number.isSafeInteger(amount)||amount<0)throw Error('Invalid experience.');character.experience+=amount;
 while(character.level<1000&&character.experience>=expForLevel(character.level+1)){character.level++;for(const key of ['hp','mana']){character['max'+key[0].toUpperCase()+key.slice(1)]+=WORLD_BALANCE.gains[key];character[key]+=WORLD_BALANCE.gains[key];}character.capacity+=WORLD_BALANCE.gains.capacity;}
}
export function addSkill(character,skill,tries=1){
 if(!SKILL_NAMES.includes(skill)||!Number.isSafeInteger(tries)||tries<0)throw Error('Invalid skill progress.');
 const progress=character.skills[skill];progress.tries+=tries;while(progress.level<200&&progress.tries>=skillRequirement(skill,progress.level+1)){progress.tries-=skillRequirement(skill,progress.level+1);progress.level++;}
}
export function addManaSpent(character,amount){character.manaSpent+=amount;while(character.magicLevel<200&&character.manaSpent>=Math.floor(1600*WORLD_BALANCE.magicMultiplier**character.magicLevel)){character.manaSpent-=Math.floor(1600*WORLD_BALANCE.magicMultiplier**character.magicLevel);character.magicLevel++;}}
