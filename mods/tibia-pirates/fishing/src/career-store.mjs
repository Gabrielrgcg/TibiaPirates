import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';import {dirname} from 'node:path';
import {GEAR,DEFAULT_LOADOUT,DEFAULT_FISHING_HERO_LOADOUT,validateLoadout} from './catalog.mjs';
import {MarineStore} from '../../naval/src/marine-store.mjs';
export class CareerStore{
  constructor(path=':memory:'){
    if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
    this.db=new DatabaseSync(path);this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS careers(identity TEXT PRIMARY KEY,coins INTEGER NOT NULL DEFAULT 0,owned TEXT NOT NULL DEFAULT '[]',loadout TEXT NOT NULL,discoveries TEXT NOT NULL DEFAULT '{}',records TEXT NOT NULL DEFAULT '{}',voyages INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS settlements(voyage TEXT NOT NULL,identity TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(voyage,identity));
      CREATE TABLE IF NOT EXISTS guests(token TEXT PRIMARY KEY,identity TEXT NOT NULL);`);
    this.db.exec('CREATE TABLE IF NOT EXISTS career_identities(identity TEXT PRIMARY KEY,wallet TEXT NOT NULL);');
    this.marine=new MarineStore(this.db);
  }
  load(identity){
    const wallet=this.wallet(identity);
    let row=this.db.prepare('SELECT * FROM careers WHERE identity=?').get(wallet);
    if(!row){this.db.prepare('INSERT OR IGNORE INTO careers(identity,loadout) VALUES(?,?)').run(wallet,JSON.stringify(DEFAULT_LOADOUT));row=this.db.prepare('SELECT * FROM careers WHERE identity=?').get(wallet);}
    return {coins:row.coins,owned:JSON.parse(row.owned),loadout:validateLoadout(JSON.parse(row.loadout),JSON.parse(row.owned)),discoveries:JSON.parse(row.discoveries),records:JSON.parse(row.records),voyages:row.voyages,cards:this.marine.collection(identity),catchCollection:this.marine.catches(identity),heroLoadout:this.marine.loadout(identity,DEFAULT_FISHING_HERO_LOADOUT),chests:this.db.prepare('SELECT result FROM marine_chests WHERE identity=? ORDER BY rowid DESC LIMIT 100').all(String(identity)).map(r=>JSON.parse(r.result))};
  }
  wallet(identity){return this.db.prepare('SELECT wallet FROM career_identities WHERE identity=?').get(String(identity))?.wallet??String(identity);}
  // Preserve an existing account wallet without duplicating or reassigning its saved coins/equipment.
  // Only verified host identities call this; new careers and marine cards remain character-scoped.
  bindCharacter(identity,accountId){if(!Number.isSafeInteger(Number(accountId))||Number(accountId)<=0)return;const legacy='account:'+accountId;if(this.db.prepare('SELECT 1 FROM careers WHERE identity=?').get(legacy)&&!this.db.prepare('SELECT 1 FROM careers WHERE identity=?').get(String(identity)))this.db.prepare('INSERT OR IGNORE INTO career_identities VALUES(?,?)').run(String(identity),legacy);}
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');this.marine.catchCache.clear();throw e;}}
  purchase(identity,itemId){return this.transaction(()=>{const c=this.load(identity),item=GEAR.find(i=>i.id===itemId);if(!item)throw Error('Unknown equipment.');if(c.owned.includes(itemId))return c;if(c.coins<item.price)throw Error('Not enough fishing coins.');c.coins-=item.price;c.owned.push(itemId);this.db.prepare('UPDATE careers SET coins=?,owned=? WHERE identity=?').run(c.coins,JSON.stringify(c.owned),this.wallet(identity));return c;});}
  equip(identity,loadout){const c=this.load(identity),valid=validateLoadout(loadout,c.owned);this.db.prepare('UPDATE careers SET loadout=? WHERE identity=?').run(JSON.stringify(valid),this.wallet(identity));return this.load(identity);}
  receipt(voyage,identity){const r=this.db.prepare('SELECT result FROM settlements WHERE voyage=? AND identity=?').get(voyage,String(identity));return r?JSON.parse(r.result):null;}
  settle(result,random){if(result.training)return;return this.transaction(()=>{
    const groups=result.teams??[{participants:result.participants,catches:result.catches??[]}];
    for(const group of groups)for(const [index,identity]of [...new Set(group.participants)].entries()){
      if(this.db.prepare('SELECT 1 FROM settlements WHERE voyage=? AND identity=?').get(result.id,identity))continue;
      const c=this.load(identity);
      let coins=0;const chests=[],count=new Set(group.participants).size;
      for(const catchItem of group.catches){c.discoveries[catchItem.speciesId]=(c.discoveries[catchItem.speciesId]??0)+1;c.records[catchItem.speciesId]=Math.max(c.records[catchItem.speciesId]??0,catchItem.value);const share=Math.floor(catchItem.value/count)+(index<catchItem.value%count?1:0);coins+=share;chests.push(this.marine.chest(result.id,catchItem,identity,share,random));}
      this.db.prepare('UPDATE careers SET coins=coins+?,voyages=voyages+1,discoveries=?,records=? WHERE identity=?').run(coins,JSON.stringify(c.discoveries),JSON.stringify(c.records),this.wallet(identity));
      this.db.prepare('INSERT INTO settlements VALUES(?,?,?)').run(result.id,identity,JSON.stringify({coins,chests}));
    }
  });}
  close(){this.db.close();}
}
