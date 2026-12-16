import {SPECIES} from './marine-species.mjs';
const rows=[
 ['Serenity','rare','serenity',0,0],['Second Wind','rare','second-wind',60,5],
 ['Wave Companion','rare','wave-companion',60,8],['Piercing Strike','rare','piercing',60,10],
 ['Gale','rare','gale',90,3],['Hunter’s Senses','epic','senses',90,8],
 ['Defensive Ink','epic','ink',90,6],['Frenzy','epic','frenzy',60,8],
 ['Glacial Tusk','epic','tusk',90,3],['Shark Form','epic','shark-form',120,0],
 ['Jet Propulsion','epic','jet',90,0],['Pack Impact','epic','impact',90,0],
 ['Colossal Skin','epic','skin',90,8],['Protective Song','epic','song',90,8],
 ['Nature Call: Megalodon','legendary','summon',360,15],['Abyssal Breath','epic','breath',0,0],
 ['Protective Tide','epic','tide',90,8],['Nature Call: White Whale','legendary','summon',360,15],
 ['Nature Call: Kraken','legendary','summon',360,15],['Nature Call: Leviathan','legendary','summon',360,15],
];
const descriptions={serenity:'Take 5% less damage.','second-wind':'Move 20% faster for 5 seconds and gain one extra standard jump.','wave-companion':'Nearby allies move 10% faster for 8 seconds.',piercing:'Your next melee hit deals 20 extra damage and knocks the enemy back.',gale:'Send a directional gust through sails and push enemy crew.',senses:'Highlight visible enemy crew and nearby marine life for 8 seconds.',ink:'Nearby allies take 20% less damage for 6 seconds.',frenzy:'Deal 15% more damage with personal attacks for 8 seconds.',tusk:'Launch an icy projectile that deals damage and slows for 3 seconds.','shark-form':'Automatically become a swimming shark on water entry. E reboards a nearby deck.',jet:'Burst forward in your aimed direction.',impact:'Strike nearby enemies with a damaging wave and knockback.',skin:'Take 30% less damage for 8 seconds.',song:'Give nearby allies a 25 HP shield for 8 seconds.',breath:'Slows and restraint expire 20% sooner.',tide:'Give nearby allies a 40 HP shield for 8 seconds.',summon:'Call this species as an ally for 15 seconds.'};
export const MARINE_CARDS=Object.freeze(SPECIES.map((s,i)=>Object.freeze({id:s.id,speciesId:s.id,species:s.name,name:rows[i][0],rarity:rows[i][1],effect:rows[i][2],description:descriptions[rows[i][2]],cooldown:rows[i][3],duration:rows[i][4],passive:['serenity','breath','shark-form'].includes(rows[i][2])})));
const index=new Map(MARINE_CARDS.map(c=>[c.id,c]));
export const cardForSpecies=id=>index.get(id);
export const CARD_DROP=Object.freeze({rare:.05,epic:.03,legendary:.01});
