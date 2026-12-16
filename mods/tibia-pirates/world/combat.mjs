export const tileDistance=(a,b)=>Math.max(Math.abs(Math.floor(a.x)-Math.floor(b.x)),Math.abs(Math.floor(a.y)-Math.floor(b.y)));
export const isDamageSpell=spell=>['energy','fire','ice','fireball','earth','death','holy'].includes(spell.kind);

// Arithmetic follows the pinned TFS src/weapons.cpp, player.cpp and creature.cpp.
export const weaponMaximum=(level,skill,attack,factor=1)=>Math.round(Math.floor(level/5)+(skill/4+1)*(attack/3)*1.03/factor);
export const defenseValue=(skill,value,factor=1)=>Math.floor((skill/4+2.23)*value*.15*factor);
const modes=new Map([['offensive',[1,.5]],['balanced',[1.2,.75]],['defensive',[2,1]]]);
export function fightFactors(mode='offensive'){
 if(!modes.has(mode))throw Error('Choose offensive, balanced or defensive fighting.');
 return modes.get(mode);
}
// TFS WeaponDistance::useWeapon, indexed by Chebyshev tile distance 1..7.
const distanceCurves={
 75:[[74,1,1],[28,2.4,8],[45,1.55,6],[58,1.25,3],[74,1,1],[90,.8,3],[104,.7,2]],
 90:[[74,1.2,1],[28,3.2,0],[45,2,0],[58,1.55,0],[74,1.2,1],[90,1,0],[90,1,0]],
 100:[[73,1.35,1],[30,3.2,4],[48,2.05,2],[65,1.5,2],[73,1.35,1],[87,1.2,-4],[90,1.1,1]]
};
export function distanceHitChance(skill,tiles,projectile,launcher){
 const cap=projectile.maxHitChance??(launcher?90:75);
 const curve=distanceCurves[cap]?.[Math.max(1,tiles)-1];
 const base=projectile.hitChance||(curve?Math.trunc(Math.fround(Math.min(skill,curve[0])*Math.fround(curve[1])))+curve[2]:distanceCurves[cap]?0:cap);
 return base+(launcher?.hitChance??0);
}
export const uniform=(min,max,random)=>min+Math.floor(Math.min(.999999999999,Math.max(0,random()))*(max-min+1));
export const armorReduction=(armor,random)=>armor>3?uniform(Math.floor(armor/2),armor-(armor%2+1),random):armor>0?1:0;
export function normal(min,max,random){
 // TFS uses a normal distribution (mean .5, deviation .25), truncated to [0,1].
 for(let n=0;n<32;n++){const u=Math.max(Number.EPSILON,random()),v=.5+.25*Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*random());if(v>=0&&v<=1)return min+Math.round(v*(max-min));}
 return Math.round((min+max)/2);
}
function expression(text,values){
 const tokens=text.match(/magicLevel|level|\d+(?:\.\d+)?|[()+*/-]/g)??[];
 if(tokens.join('')!==text.replace(/\s/g,''))throw Error('Unsupported source spell formula.');let at=0;
 const atom=()=>{const t=tokens[at++];if(t==='-')return -atom();if(t==='+')return atom();if(t==='('){const v=sum();if(tokens[at++]!==')')throw Error('Invalid source spell formula.');return v;}if(t==='level'||t==='magicLevel')return values[t];if(t!==undefined&&/^\d/.test(t))return Number(t);throw Error('Invalid source spell formula.');};
 const product=()=>{let v=atom();while(tokens[at]==='*'||tokens[at]==='/'){const op=tokens[at++],b=atom();v=op==='*'?v*b:v/b;}return v;};
 const sum=()=>{let v=product();while(tokens[at]==='+'||tokens[at]==='-'){const op=tokens[at++],b=product();v=op==='+'?v+b:v-b;}return v;};
 const result=sum();if(at!==tokens.length||!Number.isFinite(result))throw Error('Invalid source spell formula.');return result;
}
export function spellBounds(formula,c){return [expression(formula.min,c),expression(formula.max,c)];}
export function extractSpellFormula(source){
 const min=/local min\s*=\s*([^\r\n]+)/.exec(source)?.[1],max=/local max\s*=\s*([^\r\n]+)/.exec(source)?.[1];
 if(!min&&!max)return null;if(!min||!max)throw Error('Incomplete source spell formula.');const formula={min,max};spellBounds(formula,{level:1,magicLevel:0});return formula;
}
export function blockPhysical(target,damage,{armor=0,defense=0,checkShield=true,now,random}){
 target.blockAt??=now;target.blocks??=2;const elapsed=Math.floor(Math.max(0,now-target.blockAt));if(elapsed){target.blocks=Math.min(2,target.blocks+elapsed);target.blockAt+=elapsed;}
 const hasBlock=target.blocks>0,defended=hasBlock&&checkShield;
 if(hasBlock)target.blocks--;
 let block=null;
 if(defended){damage-=uniform(Math.floor(defense/2),defense,random);if(damage<=0)block='defense';}
 if(damage>0){damage-=armorReduction(armor,random);if(damage<=0)block='armor';}
 return {damage:Math.max(0,Math.floor(damage)),defended,hasBlock,block};
}
