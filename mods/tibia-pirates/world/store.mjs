import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {accountRules} from './account-rules.mjs';
import {WORLD_BALANCE,SKILL_NAMES} from './balance.mjs';
import {allowedEquipmentSlots} from './web/held-hands.mjs';
import {ItemCatalogue,STARTER_ITEMS} from './items.mjs';
import {OUTFIT_MODELS} from '../naval/src/outfit-catalog.mjs';
import {LAND_VERTICAL_LAYOUT} from '../naval/src/land-surfaces.mjs';

const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const fingerprint=value=>createHash('sha256').update(canonical(value)).digest('hex');
const owner=account=>{if(typeof account!=='string'||!account||account.length>160)throw Error('Verified account required.');return account;};
const validCount=n=>Number.isSafeInteger(n)&&n>0&&n<=1000000;

/** Separate world ledger. No table here reads or debits a website or mod wallet. */
export class WorldStore{
 constructor(path=':memory:',{catalogue=new ItemCatalogue()}={}){
  this.catalogue=catalogue;this.db=new DatabaseSync(path);const fresh=!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='world_schema'").get();
  this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS world_schema(version INTEGER PRIMARY KEY);
   INSERT OR IGNORE INTO world_schema VALUES(1);
   CREATE TABLE IF NOT EXISTS world_characters(id TEXT PRIMARY KEY,account TEXT NOT NULL,name TEXT NOT NULL COLLATE NOCASE,data TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
   CREATE UNIQUE INDEX IF NOT EXISTS world_character_names ON world_characters(name) WHERE deleted=0;
   CREATE INDEX IF NOT EXISTS world_character_owner ON world_characters(account,deleted);
   CREATE TABLE IF NOT EXISTS world_receipts(character TEXT NOT NULL,receipt TEXT NOT NULL,hash TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(character,receipt));
   CREATE TABLE IF NOT EXISTS world_leases(account TEXT PRIMARY KEY,character TEXT,activity TEXT NOT NULL,expires REAL NOT NULL);
   CREATE TABLE IF NOT EXISTS world_profiles(id TEXT PRIMARY KEY,account TEXT NOT NULL,kind TEXT NOT NULL,legacy TEXT,UNIQUE(account,kind,legacy));
   CREATE UNIQUE INDEX IF NOT EXISTS world_legacy_owner ON world_profiles(kind,legacy) WHERE legacy IS NOT NULL;
   CREATE TABLE IF NOT EXISTS world_objects(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS world_object_kind ON world_objects(kind);
   CREATE TABLE IF NOT EXISTS world_ticket_nonces(nonce TEXT PRIMARY KEY,expires REAL NOT NULL);
   INSERT OR IGNORE INTO world_schema VALUES(2);
   CREATE INDEX IF NOT EXISTS world_object_position ON world_objects(kind,json_extract(data,'$.position.x'),json_extract(data,'$.position.y'),json_extract(data,'$.position.z'));
   CREATE INDEX IF NOT EXISTS world_object_owner_position ON world_objects(kind,json_extract(data,'$.owner'),json_extract(data,'$.position.x'));
   CREATE INDEX IF NOT EXISTS world_object_expiry ON world_objects(kind,json_extract(data,'$.expires'));
   CREATE INDEX IF NOT EXISTS world_trade_first ON world_objects(kind,json_extract(data,'$.parties[0].id'),json_extract(data,'$.status'));
   CREATE INDEX IF NOT EXISTS world_trade_second ON world_objects(kind,json_extract(data,'$.parties[1].id'),json_extract(data,'$.status'));
   INSERT OR IGNORE INTO world_schema VALUES(3);
   CREATE TABLE IF NOT EXISTS world_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
   INSERT OR IGNORE INTO world_schema VALUES(4);
   CREATE TEMP TABLE loot_revision(value INTEGER NOT NULL);
   INSERT INTO loot_revision VALUES(0);
   CREATE TEMP TRIGGER loot_insert AFTER INSERT ON main.world_objects WHEN NEW.kind='corpse'
    BEGIN UPDATE loot_revision SET value=value+1; END;
   CREATE TEMP TRIGGER loot_update AFTER UPDATE ON main.world_objects WHEN OLD.kind='corpse' OR NEW.kind='corpse'
    BEGIN UPDATE loot_revision SET value=value+1; END;
   CREATE TEMP TRIGGER loot_delete AFTER DELETE ON main.world_objects WHEN OLD.kind='corpse'
    BEGIN UPDATE loot_revision SET value=value+1; END;
  `);
  this.db.prepare("INSERT OR IGNORE INTO world_metadata(key,value) VALUES('vertical-layout',?)").run(fresh?String(LAND_VERTICAL_LAYOUT.version):'1');
 }
 atomic(action){if(this.inTransaction)throw Error('Nested world transactions are not allowed.');this.db.exec('BEGIN IMMEDIATE');this.inTransaction=true;try{const result=action();this.db.exec('COMMIT');return result;}catch(error){this.db.exec('ROLLBACK');throw error;}finally{this.inTransaction=false;}}
 listCharacters(account){owner(account);return this.db.prepare('SELECT data FROM world_characters WHERE account=? AND deleted=0 ORDER BY rowid').all(account).map(r=>JSON.parse(r.data));}
 character(account,id){owner(account);const row=this.db.prepare('SELECT data FROM world_characters WHERE id=? AND account=? AND deleted=0').get(id,account);if(!row)throw Error('Character not found in your account.');const c=JSON.parse(row.data);if(c.boat){const b=this.object(c.boat.id);if(b&&b.owner===c.id)c.boat=b;}return c;}
 createCharacter(account,input){
  owner(account);if(!input||Object.keys(input).some(k=>!['name','sex','outfit'].includes(k)))throw Error('Unknown character field.');
  const check=typeof input.name==='string'&&accountRules.validateCharacterName(input.name);if(!check||!check.ok)throw Error(check?.message??'Invalid character name.');
  if(!['male','female'].includes(input.sex))throw Error('Choose a valid appearance.');
  const outfit={looktype:input.sex==='female'?136:128,head:78,body:69,legs:58,feet:76,addons:0,...input.outfit};
  this.validateOutfit(outfit,input.sex);
  return this.atomic(()=>{
   if(this.db.prepare('SELECT COUNT(*) AS n FROM world_characters WHERE account=? AND deleted=0').get(account).n>=4)throw Error('Your account has the four-character limit.');
   if(this.db.prepare('SELECT 1 FROM world_characters WHERE name=? AND deleted=0').get(input.name))throw Error('This name is already taken.');
   const c={version:1,id:randomUUID(),name:input.name,sex:input.sex,outfit,revision:0,inventoryRevision:0,...WORLD_BALANCE.start,maxHp:150,maxMana:0,
    magicLevel:0,manaSpent:0,skills:Object.fromEntries(SKILL_NAMES.map(k=>[k,{level:10,tries:0}])),food:0,bank:0,items:[],depot:[],quests:{},spells:[],blessings:0,
    home:'rookgaard',location:'rookgaard',position:null,boat:null,pvp:false,combatUntil:0,conditions:[],vip:[],map:[],createdAt:Date.now()};
   let bag;for(const item of STARTER_ITEMS){const added=this.addItem(c,item.type,item.count??1,item.parent==='inventory'?'inventory':bag);if(item.type===1988)bag=added[0].uid;}
   for(const [type,slot]of [[1988,'backpack'],[2651,'armor'],[2382,'left']])c.items.find(i=>i.type===type).slot=slot;
   c.inventoryRevision=0;this.db.prepare('INSERT INTO world_characters(id,account,name,data) VALUES(?,?,?,?)').run(c.id,account,c.name,JSON.stringify(c));return c;
  });
 }
 save(account,c){if(!this.inTransaction)return this.atomic(()=>this.save(account,c));if(!this.db.prepare('SELECT 1 FROM world_characters WHERE id=? AND account=? AND deleted=0').get(c.id,owner(account)))throw Error('Character ownership changed.');this.assertInventory(c,{capacity:false,existingItems:c.items.length});if(c.boat){if(c.boat.owner!==c.id)throw Error('Vessel ownership changed.');this.putObject('ship',c.boat);}c.revision++;this.db.prepare('UPDATE world_characters SET name=?,data=? WHERE id=? AND account=? AND deleted=0').run(c.name,JSON.stringify(c),c.id,account);return c;}
 validateOutfit(outfit,sex){if(!outfit||Object.keys(outfit).some(k=>!['looktype','head','body','legs','feet','addons'].includes(k))||!['head','body','legs','feet'].every(k=>Number.isInteger(outfit[k])&&outfit[k]>=0&&outfit[k]<=132)||!Number.isInteger(outfit.looktype)||OUTFIT_MODELS[outfit.looktype]?.sex!==sex||outfit.addons!==0)throw Error('Invalid outfit.');return {...outfit};}
 outfits(){return Object.values(OUTFIT_MODELS).map(({looktype,family,sex})=>({looktype,family,sex}));}
 appearance(account,id,outfit,now=Date.now()/1000){return this.change(account,id,c=>{if(this.db.prepare('SELECT 1 FROM world_leases WHERE character=? AND expires>?').get(id,now))throw Error('Log out of the character before editing its appearance here.');c.outfit=this.validateOutfit(outfit,c.sex);});}
 change(account,id,action){return this.atomic(()=>{const c=this.character(account,id);action(c);return this.save(account,c);});}
 transact(account,id,receipt,payload,action){
  if(typeof receipt!=='string'||receipt.length<1||receipt.length>128)throw Error('A bounded action receipt is required.');
  return this.atomic(()=>{const c=this.character(account,id),hash=fingerprint(payload),old=this.db.prepare('SELECT hash,result FROM world_receipts WHERE character=? AND receipt=?').get(id,receipt);
   if(old){if(old.hash!==hash)throw Error('Receipt replay has a different request.');return JSON.parse(old.result);}
   const result=action(c)??{ok:true};this.save(account,c);this.db.prepare('INSERT INTO world_receipts VALUES(?,?,?,?)').run(id,receipt,hash,JSON.stringify(result));return result;
  });
 }
 deleteCharacter(account,id,now=Date.now()/1000){return this.atomic(()=>{const c=this.character(account,id);if(this.db.prepare('SELECT 1 FROM world_leases WHERE character=? AND expires>?').get(id,now))throw Error('Log out of the active character first.');if(c.boat){this.deleteObject(c.boat.id);this.deleteObject('crew:'+c.boat.id);}this.db.prepare('UPDATE world_characters SET deleted=1 WHERE id=? AND account=?').run(id,account);});}
 acquire(account,id,activity,now){
  return this.atomic(()=>{if(id)this.character(account,id);owner(account);const lease=this.db.prepare('SELECT * FROM world_leases WHERE account=?').get(account);
   if(lease&&lease.expires>now&&(activity==='world'||lease.character!==id||lease.activity!==activity))throw Error('This account already has an active character or game.');
   this.db.prepare('INSERT INTO world_leases VALUES(?,?,?,?) ON CONFLICT(account) DO UPDATE SET character=excluded.character,activity=excluded.activity,expires=excluded.expires').run(account,id,activity,now+120);return {account,character:id,activity};
  });
 }
 heartbeat(account,now){this.db.prepare('UPDATE world_leases SET expires=? WHERE account=?').run(now+120,owner(account));}
 consumeTicket(nonce,expires,now){if(typeof nonce!=='string'||nonce.length>128||!Number.isFinite(expires)||expires<=now)return false;return this.db.prepare('INSERT OR IGNORE INTO world_ticket_nonces VALUES(?,?)').run(fingerprint(nonce),expires).changes===1;}
 pruneTickets(now){this.db.prepare('DELETE FROM world_ticket_nonces WHERE expires<?').run(now);}
 release(account,id){this.db.prepare('DELETE FROM world_leases WHERE account=? AND character IS ?').run(owner(account),id);}
 profile(account,kind){owner(account);if(!['arcade','ship-wars','fishing'].includes(kind))throw Error('Unknown game.');return this.atomic(()=>{let p=this.db.prepare('SELECT * FROM world_profiles WHERE account=? AND kind=? ORDER BY rowid LIMIT 1').get(account,kind);if(!p){const id='game:'+randomUUID();this.db.prepare('INSERT INTO world_profiles VALUES(?,?,?,NULL)').run(id,account,kind);p={id,account,kind,legacy:null};}return p;});}
 bindProfile(account,kind,legacy){owner(account);if(!['arcade','ship-wars','fishing'].includes(kind)||typeof legacy!=='string'||!legacy||legacy.length>160)throw Error('Verified game career required.');return this.atomic(()=>{const old=this.db.prepare('SELECT * FROM world_profiles WHERE kind=? AND legacy=?').get(kind,legacy);if(old){if(old.account!==account)throw Error('This career belongs to another account.');return old;}const existing=this.db.prepare('SELECT * FROM world_profiles WHERE account=? AND kind=? ORDER BY rowid LIMIT 1').get(account,kind);if(existing?.legacy)throw Error('This game profile already has a linked career.');const id=existing?.id??'game:'+randomUUID();if(existing)this.db.prepare('UPDATE world_profiles SET legacy=? WHERE id=?').run(legacy,id);else this.db.prepare('INSERT INTO world_profiles VALUES(?,?,?,?)').run(id,account,kind,legacy);return {id,account,kind,legacy};});}
 item(c,uid){const item=c.items.find(i=>i.uid===uid);if(!item)throw Error('Item not found in your inventory.');return item;}
 amount(c,type){return c.items.filter(i=>String(i.type)===String(type)&&!this.inDepot(c,i)).reduce((n,i)=>n+i.count,0);}
 inDepot(c,item){const seen=new Set();while(item.parent!=='inventory'){if(item.parent==='depot')return true;if(seen.has(item.uid))throw Error('Container cycle.');seen.add(item.uid);item=this.item(c,item.parent);}return false;}
 weight(c){return c.items.filter(i=>!this.inDepot(c,i)).reduce((n,i)=>n+this.catalogue.get(i.type).weight*i.count,0)/100;}
 assertInventory(c,{capacity=true,existingItems=0}={}){
  const ids=new Set(),slots=new Set();for(const item of c.items){const def=this.catalogue.get(item.type);if(ids.has(item.uid)||!validCount(item.count)||item.count>def.stack)throw Error('Invalid inventory stack.');ids.add(item.uid);this.inDepot(c,item);
   if(item.slot){const allowed=allowedEquipmentSlots(def);if(item.parent!=='inventory'||!allowed.includes(item.slot)||slots.has(item.slot))throw Error('Invalid equipment slot.');slots.add(item.slot);}
   if(!['inventory','depot'].includes(item.parent)){const parent=this.item(c,item.parent),size=this.catalogue.get(parent.type).container;if(!size||c.items.filter(i=>i.parent===parent.uid).length>size)throw Error('Container is full.');}
  }
  const hands=c.items.filter(i=>['left','right'].includes(i.slot));if(hands.length>1&&hands.some(i=>this.catalogue.get(i.type).twoHanded))throw Error('Two-handed equipment needs both hands.');
  if(c.items.length>Math.max(1000,existingItems)||capacity&&this.weight(c)>c.capacity)throw Error('Not enough capacity.');if(!Number.isSafeInteger(c.bank)||c.bank<0)throw Error('Invalid bank balance.');
 }
 addItem(c,type,count=1,parent='inventory'){
  const definition=this.catalogue.get(type);if(!validCount(count))throw Error('Invalid item count.');const added=[];
  while(count){const existing=definition.stack>1&&c.items.find(i=>String(i.type)===String(type)&&i.parent===parent&&!i.slot&&i.count<definition.stack);
   if(existing){const n=Math.min(count,definition.stack-existing.count);existing.count+=n;count-=n;added.push(existing);}else{const n=Math.min(count,definition.stack),item={uid:randomUUID(),type:definition.id,count:n,parent};c.items.push(item);count-=n;added.push(item);}
  }c.inventoryRevision++;this.assertInventory(c);return added;
 }
 removeItem(c,type,count=1){if(!validCount(count)||this.amount(c,type)<count)throw Error('You do not have enough items.');for(const item of [...c.items])if(String(item.type)===String(type)&&!this.inDepot(c,item)){const n=Math.min(count,item.count);item.count-=n;count-=n;if(!item.count){if(c.items.some(i=>i.parent===item.uid))throw Error('Empty the container first.');c.items.splice(c.items.indexOf(item),1);}if(!count)break;}c.inventoryRevision++;}
 moveItem(c,uid,parent,slot=null){
  const item=this.item(c,uid),before={...item},weight=this.weight(c),displaced=slot&&c.items.find(i=>i.uid!==uid&&i.slot===slot),oldDisplaced=displaced&&{...displaced};if(parent===uid)throw Error('A container cannot contain itself.');
  if(displaced){displaced.parent=before.parent;if(before.slot)displaced.slot=before.slot;else delete displaced.slot;}item.parent=parent;if(slot)item.slot=slot;else delete item.slot;
  try{this.assertInventory(c,{capacity:false,existingItems:c.items.length});if(this.weight(c)>Math.max(weight,c.capacity))throw Error('Not enough capacity.');}catch(error){Object.assign(item,before);if(!before.slot)delete item.slot;if(displaced){Object.assign(displaced,oldDisplaced);if(!oldDisplaced.slot)delete displaced.slot;}throw error;}c.inventoryRevision++;
 }
 gold(c){return this.amount(c,2148)+this.amount(c,2152)*100+this.amount(c,2160)*10000;}
 addGold(c,gold,parent='inventory'){if(!Number.isSafeInteger(gold)||gold<0)throw Error('Invalid gold amount.');for(const [type,value]of [[2160,10000],[2152,100],[2148,1]]){const count=Math.floor(gold/value);if(count)this.addItem(c,type,count,parent);gold%=value;}}
 removeGold(c,gold){if(!Number.isSafeInteger(gold)||gold<0||this.gold(c)<gold)throw Error('Not enough carried gold.');let remaining=gold;for(const [type,value]of [[2148,1],[2152,100],[2160,10000]]){const count=Math.min(this.amount(c,type),Math.ceil(remaining/value));if(count)this.removeItem(c,type,count);remaining-=count*value;if(remaining<=0){this.addGold(c,-remaining);break;}}}
 spend(c,gold){if(!Number.isSafeInteger(gold)||gold<0||c.bank+this.gold(c)<gold)throw Error('Not enough gold.');const coins=Math.min(this.gold(c),gold);if(coins)this.removeGold(c,coins);c.bank-=gold-coins;}
 object(id){const row=this.db.prepare('SELECT data FROM world_objects WHERE id=?').get(id);return row?JSON.parse(row.data):null;}
 deleteObject(id){this.db.prepare('DELETE FROM world_objects WHERE id=?').run(id);}
 putObject(kind,object){this.db.prepare('INSERT INTO world_objects VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(object.id,kind,JSON.stringify(object));}
 nearObjects(kind,p,radius,height,now,{owner=null,limit=1024}={}){if(![p.x,p.y,p.z,radius,height,now].every(Number.isFinite)||radius<0||radius>128||height<0||height>4||!Number.isSafeInteger(limit)||limit<1||limit>1024)throw Error('Invalid object interest query.');const ownership=owner===null?'':" AND json_extract(data,'$.owner')=?",params=[kind,p.x-radius,p.x+radius,p.y-radius,p.y+radius,p.z-height,p.z+height,now,...(owner===null?[]:[owner]),limit];this.nearQueries??=new Map();const key=owner===null?'near':'owned';if(!this.nearQueries.has(key)){
   // Ordering by expiry otherwise makes SQLite scan and parse unrelated players' corpses.
   const index=owner===null?'world_object_position':'world_object_owner_position';
   this.nearQueries.set(key,this.db.prepare("SELECT data FROM world_objects INDEXED BY "+index+" WHERE kind=? AND json_extract(data,'$.position.x') BETWEEN ? AND ? AND json_extract(data,'$.position.y') BETWEEN ? AND ? AND json_extract(data,'$.position.z') BETWEEN ? AND ? AND json_extract(data,'$.expires')>?"+ownership+" ORDER BY json_extract(data,'$.expires') DESC LIMIT ?"));
  }return this.nearQueries.get(key).all(...params).map(r=>JSON.parse(r.data));}
 snapshotRevision(){
  if(this.db.isTransaction)return null;
  this.changeQuery??=this.db.prepare('SELECT value AS local, data_version AS external FROM temp.loot_revision, pragma_data_version');
  const {local,external}=this.changeQuery.get();return local+':'+external;
 }
 activeTrades(id,now){this.tradeQuery??=this.db.prepare("SELECT data FROM world_objects WHERE kind='trade' AND json_extract(data,'$.status')='open' AND json_extract(data,'$.expires')>? AND (json_extract(data,'$.parties[0].id')=? OR json_extract(data,'$.parties[1].id')=?) LIMIT 32");return this.tradeQuery.all(now,id,id).map(r=>JSON.parse(r.data));}
 pruneObjects(kind,now){this.db.prepare("DELETE FROM world_objects WHERE id IN (SELECT id FROM world_objects WHERE kind=? AND json_extract(data,'$.expires')<=? LIMIT 256)").run(kind,now);}
 objects(kind){return this.db.prepare('SELECT data FROM world_objects WHERE kind=?').all(kind).map(r=>JSON.parse(r.data));}
 close(){this.db.close();}
}
