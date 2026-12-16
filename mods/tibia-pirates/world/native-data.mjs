export function xmlTree(xml){
 const root={tag:'document',attrs:{},children:[]},stack=[root];
 for(const token of xml.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<([^>]+)>/g)){
  const tag=token[1].trim();if(tag.startsWith('?')||tag.startsWith('!'))continue;
  if(tag.startsWith('/')){if(stack.length===1||stack.at(-1).tag!==tag.slice(1).trim())throw Error('Unbalanced native XML.');stack.pop();continue;}
  const name=/^[\w:-]+/.exec(tag)?.[0];if(!name)throw Error('Invalid native XML tag.');const attrs={};for(const a of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g))attrs[a[1]]=a[2].replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
  const node={tag:name,attrs,children:[]};stack.at(-1).children.push(node);if(!tag.endsWith('/'))stack.push(node);
 }if(stack.length!==1)throw Error('Incomplete native XML.');return root.children[0];
}
const find=(node,tag)=>node?.children.find(c=>c.tag===tag),num=(v,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback;
const DAMAGE_NAMES=new Set(['melee','physical','fire','energy','earth','poison','ice','holy','death','lifedrain','manadrain','drown','drowning','healing']);
const CONDITION_NAMES=new Set(['speed','outfit','invisible','drunk','strength','drunkness','poisoncondition']);
export function parseMonster(xml,itemNames){
 const root=xmlTree(xml);if(root?.tag!=='monster')throw Error('Expected a native monster definition.');
 const attack=node=>{const a=node.attrs,name=(a.name??'').toLowerCase(),attributes=Object.fromEntries(node.children.filter(c=>c.tag==='attribute').map(c=>[c.attrs.key,c.attrs.value]));
  const type=DAMAGE_NAMES.has(name)?name:name.endsWith('field')?name:CONDITION_NAMES.has(name)?name:a.script?'script':'unsupported';
  return {type,name,interval:Math.max(.2,num(a.interval,2000)/1000),chance:num(a.chance,100),min:Math.min(Math.abs(num(a.min)),Math.abs(num(a.max))),max:Math.max(Math.abs(num(a.min)),Math.abs(num(a.max)),a.attack?Math.ceil(num(a.skill)*num(a.attack)*.05+num(a.attack)*.5):0),range:num(a.range,type==='melee'?1.5:7),radius:num(a.radius),length:num(a.length),spread:num(a.spread),duration:num(a.duration,6000)/1000,speed:num(a.speedchange),looktype:a.looktype?num(a.looktype):undefined,monster:a.monster?.toLowerCase(),script:a.script,...attributes};};
 const loot=node=>{const a=node.attrs,id=a.id?num(a.id):itemNames.get((a.name??'').toLowerCase());if(!id)throw Error('Unknown native loot item: '+a.name);return {type:id,chance:num(a.chance,100000),max:Math.max(1,num(a.countmax,1)),children:find(node,'inside')?.children.filter(n=>n.tag==='item').map(loot)??[]};};
 const flags=Object.assign({},...(find(root,'flags')?.children??[]).map(c=>c.attrs)),defenses=find(root,'defenses');
 return {id:root.attrs.name.toLowerCase(),name:root.attrs.name,description:root.attrs.nameDescription,race:root.attrs.race,hp:num(find(root,'health')?.attrs.max,1),experience:num(root.attrs.experience),speed:num(root.attrs.speed,100),looktype:num(find(root,'look')?.attrs.type),corpse:num(find(root,'look')?.attrs.corpse),armor:num(defenses?.attrs.armor),defense:num(defenses?.attrs.defense),hostile:flags.hostile!=='0',range:Math.max(1,num(flags.targetdistance,1)),fleeAt:num(flags.runonhealth),
  attacks:(find(root,'attacks')?.children??[]).map(attack),defenses:(defenses?.children??[]).map(attack),loot:(find(root,'loot')?.children??[]).map(loot),
  elements:Object.assign({},...(find(root,'elements')?.children??[]).map(c=>c.attrs)),immunities:(find(root,'immunities')?.children??[]).flatMap(c=>c.attrs.name?[c.attrs.name]:Object.entries(c.attrs).filter(([,v])=>v==='1').map(([k])=>k)),maxSummons:num(find(root,'summons')?.attrs.maxSummons,2),summons:(find(root,'summons')?.children??[]).map(c=>({name:c.attrs.name.toLowerCase(),interval:num(c.attrs.interval,10000)/1000,chance:num(c.attrs.chance,10)}))};
}
const SPELL_KINDS={Light:'light','Light Healing':'heal','Intense Healing':'heal','Ultimate Healing':'heal','Cure Poison':'antidote','Energy Strike':'energy','Flame Strike':'fire','Ice Strike':'ice','Death Strike':'death','Terra Strike':'earth','Divine Missile':'holy',Haste:'haste','Magic Shield':'shield','Magic Rope':'rope',Food:'food'};
const RUNE_KINDS={'Fireball Rune':'fireball','Heavy Magic Missile Rune':'energy','Holy Missile Rune':'holy','Icicle Rune':'ice','Stalagmite Rune':'earth','Sudden Death Rune':'death'};
export function parseSpells(xml){const root=xmlTree(xml),spells=[];
 for(const node of root.children){const a=node.attrs,kind=(node.tag==='rune'?RUNE_KINDS:SPELL_KINDS)[a.name];if(!kind)continue;
  spells.push({id:a.name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),name:a.name,kind,script:a.script,words:a.words??'',level:num(a.level,1),magicLevel:num(a.magiclevel),mana:num(a.mana),soul:num(a.soul),cooldown:num(a.cooldown,2000)/1000,range:num(a.range,7),price:num(a.level,1)*20,...(node.tag==='rune'?{item:num(a.id),charges:num(a.charges,1)}:{})});
 }return spells;
}
export function parseShop(xml){const root=xmlTree(xml),out={buy:{},sell:{}};for(const p of find(root,'parameters')?.children??[]){const dest=p.attrs.key==='shop_buyable'?out.buy:p.attrs.key==='shop_sellable'?out.sell:null;if(dest)for(const entry of p.attrs.value.split(';')){const [name,id,price]=entry.split(',');if(name&&id&&price)dest[id]=num(price);}}return out;}

export function parseFields(xml,itemArt){const fields={};for(const [kind,id]of [['firefield',1487],['poisonfield',1490],['energyfield',1491]]){
 const source=new RegExp('<item id="'+id+'"[\\s\\S]*?</item>').exec(xml)?.[0];if(!source)throw Error('Missing native magic field '+id);const root=xmlTree(source),attrs=Object.fromEntries(root.children.map(n=>[n.attrs.key,n.attrs.value])),field=root.children.find(n=>n.attrs.key==='field'),values=Object.fromEntries(field.children.map(n=>[n.attrs.key,num(n.attrs.value)]));
 fields[kind]={art:itemArt.get(id)?.clientId,duration:num(attrs.duration,120),initial:values.initdamage??values.start??0,damage:kind==='poisonfield'?values.start:values.damage??0,interval:(values.ticks??5000)/1000};
 }return fields;}

/** Numeric potion recipes only; source vocation restrictions do not apply to the classless world. */
export function parsePotions(lua){const result=new Map();for(const match of lua.matchAll(/\[(\d+)\]\s*=\s*\{([^]*?)(?=\n\t\},?)/g)){const source=match[2],value={level:Number(/level\s*=\s*(\d+)/.exec(source)?.[1]??1),flask:Number(/flask\s*=\s*(\d+)/.exec(source)?.[1]??0)};for(const kind of ['health','mana']){const range=new RegExp(kind+'\\s*=\\s*\\{(\\d+),\\s*(\\d+)').exec(source);if(range)value[kind]=[Number(range[1]),Number(range[2])];}if(value.flask&&(value.health||value.mana))result.set(Number(match[1]),value);}return result;}

export function parseFieldItems(xml,itemArt){const result=new Map();for(const match of xml.matchAll(/<item id="(\d+)"[^]*?<\/item>/g)){if(!match[0].includes('key="field"'))continue;const root=xmlTree(match[0]),field=root.children.find(n=>n.attrs.key==='field');if(!field)continue;const values=Object.fromEntries(field.children.map(n=>[n.attrs.key,num(n.attrs.value)])),type=field.attrs.value==='poison'?'poisonfield':field.attrs.value+'field';result.set(Number(match[1]),{type,art:itemArt.get(Number(match[1]))?.clientId,initial:values.initdamage??values.start??values.damage??0,damage:values.damage??values.start??0,interval:(values.ticks??5000)/1000});}return result;}

export function parseWeapons(xml){
 const result=new Map();
 for(const {tag,attrs:a} of xmlTree(xml).children){
  if(!a.id)continue;
  const def={};
  if(tag==='wand'){def.wand={level:num(a.level,1),mana:num(a.mana),min:num(a.min),max:num(a.max),type:a.type};def.slot='hand';}
  else if(a.level)def.level=num(a.level);
  if(a.unproperly)def.wieldUnproperly=a.unproperly==='1'||a.unproperly==='true';
  if(a.breakchance)def.breakChance=num(a.breakchance)/100;
  if(a.action==='removecharge')def.usesCharge=true;
  if(a.script)def.weaponScript=a.script;
  if(Object.keys(def).length)result.set(Number(a.id),def);
 }
 return result;
}

/** Shared by fresh exports and previously installed local catalogues. */
export function itemCombatAttributes(item){
 const a=item.attributes,out={};
 if(item.article)out.article=item.article;
 if(item.plural)out.plural=item.plural;
 for(const [attr,key] of Object.entries({extradef:'extraDefense',extradefense:'extraDefense',attackspeed:'attackSpeed',hitchance:'hitChance',maxhitchance:'maxHitChance'})){
  if(a[attr]!==undefined)out[key]=Number(a[attr]);
 }
 if(a.ammotype)out.ammoFamily=a.ammotype;
 if(a.charges){out.charges=Number(a.charges);if(a.decayto)out.chargeTo=Number(a.decayto);}
 if(a.description)out.description=a.description;
 if(a.shoottype)out.shot=a.shoottype.toLowerCase();
 if(a.magiclevelpoints)out.magicLevelBonus=Number(a.magiclevelpoints);
 for(const element of ['fire','ice','earth','energy','death','holy']){
  if(a['element'+element])out.elementAttack={type:element,value:Number(a['element'+element])};
 }
 for(const [attr,skill] of Object.entries({skillsword:'sword',skillclub:'club',skillaxe:'axe',skilldist:'distance',skillshield:'shielding',skillfist:'fist'})){
  if(a[attr]){out.skillBonuses??={};out.skillBonuses[skill]=Number(a[attr]);}
 }
 for(const element of ['physical','energy','fire','earth','ice','holy','death','lifedrain','manadrain','drown']){
  let percent=Number(a['absorbpercent'+element]??0)+Number(a.absorbpercentall??0)+Number(a.absorbpercentallelements??0);
  if(['earth','fire','energy','ice'].includes(element))percent+=Number(a.absorbpercentelements??0);
  if(['earth','fire','energy','ice','holy','death'].includes(element))percent+=Number(a.absorbpercentmagic??0);
  if(percent){out.protections??={};out.protections[element]=percent;}
  const field=Number(a['fieldabsorbpercent'+element]??0);if(field){out.fieldProtections??={};out.fieldProtections[element]=field;}
 }
 return out;
}
