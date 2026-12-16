import {readFileSync as read,writeFileSync as write,renameSync,unlinkSync,existsSync,mkdirSync,statfsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {parseItemsOtb} from '../../../../tools/otbm-slice/src/itemsotb.ts';
import {parseSpawnXml} from '../../../../tools/otbm-slice/src/spawns.ts';
import {mainlandSelection,mainlandDirectory} from '../../fishing/scripts/mainland-selection.mjs';
import {itemCombatAttributes,xmlTree,parseMonster,parseShop,parseFields,parsePotions,parseFieldItems,parseWeapons} from '../native-data.mjs';
import {combatSpells,addRuneStats} from './combat-spells.mjs';
import {isLitTorch,isTorchStage} from '../web/lighting.mjs';
import {nativeMechanisms} from './native-mechanisms.mjs';
import {nativeMovableItems} from './native-items.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {attachLand} from '../../naval/src/land-world.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {EMPTY_PLACEMENTS} from '../../fishing/src/world-placements.mjs';

/** Runtime GOD offsets must not be baked into immutable item/spawn anchors. */
export function loadCatalogueLand(directory,load=loadMainland){
 const temp={map:{}};attachLand(temp,load({enabled:true,directory,placementSource:()=>EMPTY_PLACEMENTS}).profile);return temp.land;
}

export function buildWorldData({directory=resolve('assets/map/mainland'),outputFile}={}){
 directory=mainlandDirectory(directory);outputFile=resolve(outputFile??resolve(directory,'world-catalogue.json'));mkdirSync(dirname(outputFile),{recursive:true});const disk=statfsSync(dirname(outputFile));if(disk.bavail*disk.bsize<3*1024**3+16*1048576)throw Error('Private export needs at least 3 GiB free plus its 16 MiB maximum output before scanning the map.');const selection=mainlandSelection(directory),{inventory,member}=selection,manifest=JSON.parse(read(resolve(directory,'manifest.json'))),origin=manifest.origin;
 const definitions=parseItemsXml(read('third_party/tfs/data/items/items.xml','latin1')),otb=parseItemsOtb(read('third_party/tfs/data/items/items.otb')).items,names=new Map();for(const item of definitions.values())if(item.name&&!names.has(item.name.toLowerCase()))names.set(item.name.toLowerCase(),item.id);
 const weaponNames={club:'club',sword:'sword',axe:'axe',distance:'distance'},slots={head:'head',body:'armor',legs:'legs',feet:'feet',necklace:'necklace',ring:'ring',backpack:'backpack',ammo:'ammo',hand:'hand','two-handed':'hand'};
 const food=new Map([...read('third_party/tfs/data/actions/scripts/other/food.lua','utf8').matchAll(/\[(\d+)\]\s*=\s*\{(\d+),/g)].map(m=>[Number(m[1]),Number(m[2])*12]));
 const items=[...definitions.values()].map(i=>{const a=i.attributes,skill=weaponNames[a.weapontype],native=otb.get(i.id);return {id:i.id,name:i.name,...itemCombatAttributes(i),art:native?.clientId,weight:Number(a.weight??0),movable:Boolean(native?.flags&64),pickupable:Boolean(native?.flags&32),blockSolid:Boolean(native?.flags&1),useWith:[2120,2554,2553,2580,2302].includes(i.id),stack:native?.flags&128?100:1,container:i.containerSize??0,slot:a.weapontype==='shield'?'shield':slots[a.slottype]??(skill?'hand':null),shield:a.weapontype==='shield',skill,attack:Number(a.attack??0),defense:Number(a.defense??0),armor:Number(a.armor??0),twoHanded:a.slottype==='two-handed',range:Number(a.range??a.shootrange??(skill==='distance'?7:1.5)),...(food.has(i.id)?{food:food.get(i.id)}:{}),...(a.ammotype?{ammo:{arrow:2544,bolt:2543}[a.ammotype]}:{})};});
 const toggles=new Map([...read('third_party/tfs/data/actions/scripts/other/decayto.lua','utf8').matchAll(/\[(\d+)\]\s*=\s*(\d+)/g)].map(m=>[Number(m[1]),Number(m[2])]));
 for(const item of items)if(isTorchStage(item.id)){const a=definitions.get(item.id).attributes;Object.assign(item,{toggle:toggles.get(item.id),duration:Number(a.duration??0),decayTo:a.decayto===undefined?undefined:Number(a.decayto),light:isLitTorch(item.id)});}
 const potions=parsePotions(read('third_party/tfs/data/actions/scripts/other/potions.lua','utf8'));for(const i of items)if(potions.has(i.id))i.potion=potions.get(i.id);
 const weapons=parseWeapons(read('third_party/tfs/data/weapons/weapons.xml','utf8'));for(const i of items)if(weapons.has(i.id))Object.assign(i,weapons.get(i.id));
 const index=xmlTree(read('third_party/tfs/data/monster/monsters.xml','utf8')),files=new Map(index.children.map(n=>[n.attrs.name.toLowerCase(),n.attrs.file])),monsters=new Map(),spawns=[],missing=new Set();
 const source=read('assets/map/master-spawn.xml','utf8');let serial=0;
 for(const group of parseSpawnXml(source))for(const creature of group.creatures){if(creature.kind!=='monster'||!member(creature.pos))continue;const name=creature.name.toLowerCase(),file=files.get(name);if(!file){missing.add(name);continue;}
  if(!monsters.has(name)){const monster=parseMonster(read(resolve('third_party/tfs/data/monster',file),'utf8'),names);monsters.set(name,{...monster,id:name});}
  const p=creature.pos;spawns.push({id:'spawn:'+serial++,type:name,x:origin.x+p.x-inventory.sourceBounds.x1+.5,y:origin.y-(p.y-inventory.sourceBounds.y1+.5),floor:p.z,respawn:Math.max(10,creature.spawntime??60)});
 }
 const spells=combatSpells(new URL('../../../../third_party/tfs/data/',import.meta.url)),shop=parseShop(read('server/data-overlay/npc/Riona.xml','utf8'));
 // Custom supplies reuse native icons after the server-id to client-id translation.
 for(const [id,nativeId]of Object.entries({'world:timber':5901,'world:fitting':5880,'world:sailcloth':5912,'world:chart':1955,'world:cannonball':1281,'world:honey-flower':2103})){const native=otb.get(nativeId);if(!native)throw Error('Missing supply icon '+nativeId);items.push({id,art:native.clientId});}
 const adaptations=[];
 for(const monster of monsters.values())for(const summon of monster.summons)if(!monsters.has(summon.name)){const file=files.get(summon.name);if(!file&&summon.name==='squidgy slime'){monsters.set(summon.name,{...structuredClone(monsters.get('slime')),id:summon.name,name:'Squidgy Slime',description:'a squidgy slime',experience:0,loot:[],summons:[]});adaptations.push('The pinned Slime names an absent Squidgy Slime. Offspring reuse its ordinary body/attacks and award no experience or loot.');}else if(!file)missing.add(summon.name);else monsters.set(summon.name,{...parseMonster(read(resolve('third_party/tfs/data/monster',file),'utf8'),names),id:summon.name});}
 Object.assign(shop.buy,{2302:60,7618:45,7620:50,2553:50,'world:timber':2,'world:fitting':5,'world:sailcloth':3,'world:cannonball':10});
 const campShop=JSON.parse(read('content/shop/catalog.json','utf8'));for(const item of campShop.items)if(item.kind==='item'&&Number.isSafeInteger(item.itemId)){if(Number.isSafeInteger(item.price)&&item.price>0)shop.buy[item.itemId]=item.price;if(Number.isSafeInteger(item.sellPrice)&&item.sellPrice>0)shop.sell[item.itemId]=item.sellPrice;}
 const specialAttacks=[...new Set([...monsters.values()].flatMap(m=>[...m.attacks,...m.defenses].filter(a=>['script','unsupported'].includes(a.type)).map(a=>m.name+':'+a.name+':'+(a.script??''))))];
 const fields=parseFields(read('third_party/tfs/data/items/items.xml','latin1'),otb);
 const fishingSource=read('third_party/tfs/data/actions/scripts/tools/fishing.lua','utf8'),waterList=/local waterIds\s*=\s*\{([^]*?)\}/.exec(fishingSource);if(!waterList)throw Error('Missing source fishing waters.');const fishing={ids:new Set(waterList[1].match(/\d+/g).map(Number).filter(id=>id!==10499)),rows:[]};
 const fixedLights=[];
 const mechanisms=nativeMechanisms(selection,origin,otb,parseFieldItems(read('third_party/tfs/data/items/items.xml','latin1'),otb),fishing,fixedLights);
 fishing.rows.sort((a,b)=>a[4]-b[4]||a[1]-b[1]||a[5]-b[5]||a[0]-b[0]);const waters=[];for(const r of fishing.rows){const last=waters.at(-1);if(last&&last[1]===r[1]&&last[4]===r[4]&&last[5]===r[5]&&last[0]+last[2]===r[0])last[2]++;else waters.push([...r]);}
 const temp={land:loadCatalogueLand(directory)};
 for(const s of spawns)s.z=temp.land.floorPoint({x:s.x,y:s.y,z:landFloorHeight(s.floor)},s.floor).z;
 for(const m of mechanisms)if(m.point&&Number.isInteger(m.floor))m.point=temp.land.floorPoint(m.point,m.floor);
 const nativeItems=nativeMovableItems({selection,directory,origin,otb,definitions,land:temp.land,mechanisms});
 const data={version:2,combatRevision:1,nativeItems,fixedLights,sourceSha256:inventory.sourceSha256,collisionRevision:manifest.land.revision,items:addRuneStats(items,spells),monsters:[...monsters.values()],spawns,spells,shop,fields,mechanisms,fishing:waters,report:{missing:[...missing],specialAttacks,adaptations}};
 const bytes=Buffer.from(JSON.stringify(data));const remaining=statfsSync(dirname(outputFile));if(bytes.length>16*1048576||remaining.bavail*remaining.bsize-bytes.length<3*1024**3)throw Error('World data exceeds local disk/data budget.');
 if(missing.size)throw Error('Missing selected monster definitions: '+[...missing].join(', '));
 data.revision=createHash('sha256').update(bytes).digest('hex');const output=Buffer.from(JSON.stringify(data));write(outputFile,output);
 const report={bytes:output.length,nativeItems:nativeItems.items.length,monsters:monsters.size,spawns:spawns.length,spells:spells.length,...data.report};console.log(JSON.stringify(report));return report;
}
// Upgrade the installed private catalogue without regenerating unrelated movable-item geometry.
function refreshLights(){
 const directory=mainlandDirectory(resolve('assets/map/mainland')),file=resolve(directory,'world-catalogue.json');
 const original=read(file),data=JSON.parse(original),selection=mainlandSelection(directory),manifest=JSON.parse(read(resolve(directory,'manifest.json')));
 if(data.sourceSha256!==selection.inventory.sourceSha256||data.collisionRevision!==manifest.land.revision)throw Error('Installed catalogue and map differ.');
 const lights=[];nativeMechanisms(selection,manifest.origin,parseItemsOtb(read('third_party/tfs/data/items/items.otb')).items,new Map(),null,lights,true);
 data.fixedLights=lights;delete data.revision;data.revision=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 const bytes=Buffer.from(JSON.stringify(data)),disk=statfsSync(directory);
 if(bytes.length>16*1048576||disk.bavail*disk.bsize-bytes.length<3*1024**3)throw Error('Lighting export exceeds the private data budget.');
 const temporary=file+'.lights-'+process.pid;
 try{write(temporary,bytes,{flag:'wx'});if(!read(file).equals(original))throw Error('Catalogue changed during lighting export.');renameSync(temporary,file);}
 finally{if(existsSync(temporary))unlinkSync(temporary);}
 console.log('Exported '+lights.length+' fixed light sources.');
}
if(process.argv[2]==='--lights-only'&&process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)refreshLights();
else if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const args=process.argv.slice(2);if(args.length&&(args.length!==2||args[0]!=='--output'))throw Error('Usage: build-data.mjs [--output STAGED_CATALOGUE]');buildWorldData(args.length?{outputFile:args[1]}:{});}
