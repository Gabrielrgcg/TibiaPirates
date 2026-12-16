// Starter definitions match our account starter kit and the pinned 8.60 items.xml.
// The native export extends these with the complete selected world catalogue.
import {isTorchStage} from './web/lighting.mjs';
const rows=[
 [1987,'bag',800,{container:8,slot:'backpack'}],
 [2050,'torch',500,{slot:'hand',toggle:2051}],[2051,'lit torch',500,{slot:'hand',toggle:2050,light:true,duration:600,decayTo:2053}],
 [2052,'torch',450,{slot:'hand',toggle:2053}],[2053,'lit torch',450,{slot:'hand',toggle:2052,light:true,duration:300,decayTo:2055}],
 [2054,'torch',400,{slot:'hand',toggle:2055}],[2055,'lit torch',400,{slot:'hand',toggle:2054,light:true,duration:300,decayTo:2056}],
 [2056,'burnt down torch',350,{slot:'hand',duration:300,decayTo:0}],
 [1988,'backpack',1800,{container:20,slot:'backpack'}],[2651,'coat',1200,{armor:1,slot:'armor'}],[2382,'club',2500,{attack:7,defense:7,skill:'club',slot:'hand'}],
 [2666,'meat',1300,{stack:100,food:180}],[2676,'banana',180,{stack:100,food:60}],[2689,'bread',500,{stack:100,food:120}],
 [2120,'rope',1800,{}],[2554,'shovel',3500,{}],[2580,'fishing rod',850,{}],[3976,'worm',10,{stack:100}],
 [2148,'gold coin',10,{stack:100,currency:1}],[2152,'platinum coin',10,{stack:100,currency:100}],[2160,'crystal coin',10,{stack:100,currency:10000}],[2384,'rapier',1500,{attack:10,defense:8,skill:'sword',slot:'hand'}],[2468,'studded legs',2800,{armor:2,slot:'legs'}],
 [2512,'wooden shield',4000,{defense:14,slot:'shield'}],[7618,'health potion',180,{stack:100,potion:{health:[125,175],level:1,flask:7636}}],[7620,'mana potion',180,{stack:100,potion:{mana:[75,125],level:1,flask:7636}}],
 [2544,'arrow',70,{stack:100,slot:'ammo',attack:25}],[2456,'bow',3100,{skill:'distance',slot:'hand',twoHanded:true,range:7,ammo:2544}],
 [7636,'empty small potion flask',180,{}],
 [2173,'amulet of loss',420,{slot:'necklace',lossProtection:true}],
 ['world:timber','timber',1000,{stack:100,art:5901}],['world:fitting','iron fitting',1000,{stack:100,art:5880}],
 ['world:sailcloth','sailcloth',500,{stack:100,art:5912}],['world:chart','sailing chart',100,{art:1955,quest:true}],
 ['world:cannonball','cannonball',2500,{stack:100,art:1281}],['world:honey-flower','honey flower',100,{art:2103,quest:true}],
];
export class ItemCatalogue{
 constructor(native=[]){this.items=new Map(rows.map(([id,name,weight,attributes])=>[String(id),{id,name,weight,stack:1,...attributes}]));for(const item of native)this.items.set(String(item.id),Object.freeze({...this.items.get(String(item.id)),...item,...(isTorchStage(item.id)?{slot:'hand'}:{})}));}
 get(id){const item=this.items.get(String(id));if(!item)throw Error('Unknown item.');return item;}
}
export function describeItem(d,item={}){
 const count=item.count??1,stats=[];
 const signed=n=>n>0?'+'+n:String(n);
 if(d.range>1.5&&(d.skill==='distance'||d.wand))stats.push('Range:'+d.range);
 if(d.attack||d.elementAttack)stats.push('Atk:'+(d.attack??0)+(d.elementAttack?' physical + '+d.elementAttack.value+' '+d.elementAttack.type:''));
 if(d.magicLevelBonus)stats.push('magic level '+signed(d.magicLevelBonus));
 if(d.defense||d.extraDefense)stats.push('Def:'+(d.defense??0)+(d.extraDefense?' '+signed(d.extraDefense):''));
 if(d.armor)stats.push('Arm:'+d.armor);
 if(d.container)stats.push('Vol:'+d.container);
 if(d.hitChance)stats.push('Hit%:'+signed(d.hitChance));
 for(const [skill,value] of Object.entries(d.skillBonuses??{}))stats.push(skill+' '+signed(value));
 for(const [element,value] of Object.entries(d.protections??{}))stats.push('protection '+element+' '+signed(value)+'%');
 const name=count>1?count+' '+(d.plural??d.name+'s'):(d.article??(/^[aeiou]/i.test(d.name)?'an':'a'))+' '+d.name;
 const text=['You see '+name.trim()+(stats.length?' ('+stats.join(', ')+')':'')+'.'];
 const charges=item.charges??d.runeCharges??d.charges;if(charges!=null)text.push('It has '+charges+' charge'+(charges===1?'':'s')+' left.');
 if(d.magicLevel)text.push('Required magic level: '+d.magicLevel+'.');
 if(d.level>1||d.wand?.level>1)text.push('Required level: '+(d.level??d.wand.level)+'.');
 if(d.weight)text.push((count>1?'They weigh ':'It weighs ')+(d.weight*count/100).toFixed(2)+' oz.');
 if(d.description)text.push(d.description);
 return text.join(' ');
}
export const STARTER_ITEMS=Object.freeze([{type:1988,parent:'inventory',slot:'backpack'},{type:2651,parent:'inventory',slot:'armor'},{type:2382,parent:'inventory',slot:'hand'},{type:2666,parent:'backpack',count:3},{type:2050,parent:'backpack'}]);
