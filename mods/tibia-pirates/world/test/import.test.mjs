import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMonster,parseSpells,parseShop,parsePotions,parseFieldItems} from '../native-data.mjs';

test('native monster import keeps source experience, attacks and nested loot probabilities',()=>{
 const monster=parseMonster('<monster name="Rat" experience="5" speed="134"><health max="20"/><look type="21" corpse="5964"/><attacks><attack name="melee" interval="2000" min="0" max="-8"/></attacks><defenses armor="1" defense="1"/><loot><item id="2148" countmax="4" chance="100000"/><item id="1988" chance="50000"><inside><item id="2666" chance="50000"/></inside></item></loot></monster>',new Map());
 assert.equal(monster.experience,5);assert.equal(monster.looktype,21);assert.equal(monster.hp,20);assert.equal(monster.attacks[0].max,8);assert.equal(monster.attacks[0].interval,2);
 assert.equal(monster.loot[1].children[0].chance,50000);
});
test('world spells retain requirements without vocation or premium gates and shops preserve prices',()=>{
 const spells=parseSpells('<spells><instant name="Light" words="utevo lux" level="8" mana="20" premium="1" cooldown="2000"><vocation name="Sorcerer"/></instant></spells>');
 assert.equal(spells[0].level,8);assert.equal(spells[0].mana,20);assert.equal(spells[0].vocation,undefined);assert.equal(spells[0].premium,undefined);
 const shop=parseShop('<npc><parameters><parameter key="shop_buyable" value="rope,2120,50;shovel,2554,10"/><parameter key="shop_sellable" value="rapier,2384,5"/></parameters></npc>');
 assert.equal(shop.buy[2120],50);assert.equal(shop.sell[2384],5);
});

test('native potion and field imports retain numeric recipes without class restrictions',()=>{
 const potions=parsePotions('[7618] = { -- potion\n\t\thealth = {125, 175},\n\t\tflask = 7636\n\t},');assert.deepEqual(potions.get(7618).health,[125,175]);const f=parseFieldItems('<items><item id="1490"><attribute key="field" value="poison"><attribute key="ticks" value="5000"/><attribute key="start" value="5"/></attribute></item></items>',new Map([[1490,{clientId:1}]]));assert.equal(f.get(1490).type,'poisonfield');assert.equal(f.get(1490).damage,5);assert.equal(f.get(1490).interval,5);
});
