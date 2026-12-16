import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomInt} from 'node:crypto';
import {cardForSpecies,CARD_DROP} from './marine-cards.mjs';
import {validateHeroLoadout} from './hero-loadout.mjs';

/** Separate Pirates progression. It never touches the website card economy. */
export class MarineStore{
 constructor(path=':memory:'){
  if(typeof path==='string'&&path!==':memory:')mkdirSync(dirname(path),{recursive:true});
  this.ownsDatabase=typeof path==='string';this.db=this.ownsDatabase?new DatabaseSync(path):path;
  this.db.exec(`CREATE TABLE IF NOT EXISTS marine_cards(identity TEXT NOT NULL,card_id TEXT NOT NULL,copies INTEGER NOT NULL,PRIMARY KEY(identity,card_id));
   CREATE TABLE IF NOT EXISTS marine_chests(receipt TEXT PRIMARY KEY,identity TEXT NOT NULL,result TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS marine_loadouts(identity TEXT PRIMARY KEY,card_id TEXT,item_id TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS marine_outbox(identity TEXT NOT NULL,card_id TEXT NOT NULL,copies INTEGER NOT NULL,PRIMARY KEY(identity,card_id));`);
  this.db.exec('CREATE INDEX IF NOT EXISTS marine_chests_identity ON marine_chests(identity);');
  this.catchCache=new Map();this.dataVersion=this.db.prepare('PRAGMA data_version');this.catchVersion=this.dataVersion.get().data_version;
 }
 catches(identity){
  const version=this.dataVersion.get().data_version;
  if(version!==this.catchVersion){this.catchCache.clear();this.catchVersion=version;}
  identity=String(identity);
  if(!this.catchCache.has(identity)){
   if(this.catchCache.size>=256)this.catchCache.delete(this.catchCache.keys().next().value);
   const rows=this.db.prepare("SELECT json_extract(result,'$.speciesId') AS speciesId,COUNT(*) AS count FROM marine_chests WHERE identity=? GROUP BY speciesId ORDER BY speciesId").all(identity);
   this.catchCache.set(identity,rows.map(row=>({speciesId:row.speciesId,count:row.count})));
  }
  return this.catchCache.get(identity);
 }
 collection(identity){return this.db.prepare('SELECT card_id AS id,copies FROM marine_cards WHERE identity=? ORDER BY card_id').all(String(identity));}
 unlocks(identity){return this.collection(identity).map(c=>c.id);}
 loadout(identity,fallback={cardId:null,itemId:'hammer'}){const r=this.db.prepare('SELECT card_id AS cardId,item_id AS itemId FROM marine_loadouts WHERE identity=?').get(String(identity));return {...(r??fallback)};}
 equip(identity,value,owned=this.unlocks(identity)){const loadout=validateHeroLoadout(value,owned);this.db.prepare('INSERT INTO marine_loadouts VALUES(?,?,?) ON CONFLICT(identity) DO UPDATE SET card_id=excluded.card_id,item_id=excluded.item_id').run(String(identity),loadout.cardId,loadout.itemId);return loadout;}
 grant(identity,cardId){if(!cardForSpecies(cardId))throw Error('Invalid marine card.');identity=String(identity);this.db.prepare('INSERT INTO marine_cards VALUES(?,?,1) ON CONFLICT(identity,card_id) DO UPDATE SET copies=copies+1').run(identity,cardId);const copies=this.db.prepare('SELECT copies FROM marine_cards WHERE identity=? AND card_id=?').get(identity,cardId).copies;this.db.prepare('INSERT INTO marine_outbox VALUES(?,?,?) ON CONFLICT(identity,card_id) DO UPDATE SET copies=excluded.copies').run(identity,cardId,copies);}
 chest(voyage,catchItem,identity,coins,random=()=>randomInt(0,1_000_000)/1_000_000){
  identity=String(identity);const receipt=JSON.stringify([voyage,catchItem.creatureId,identity]),prior=this.db.prepare('SELECT result FROM marine_chests WHERE receipt=?').get(receipt);if(prior)return JSON.parse(prior.result);
  const card=cardForSpecies(catchItem.speciesId),roll=random(),result={creatureId:catchItem.creatureId,speciesId:catchItem.speciesId,coins,roll,cardId:card&&roll<CARD_DROP[card.rarity]?card.id:null};
  if(result.cardId){const priorCopies=this.db.prepare('SELECT copies FROM marine_cards WHERE identity=? AND card_id=?').get(identity,result.cardId)?.copies??0;result.newCard=priorCopies===0;result.copies=priorCopies+1;this.grant(identity,result.cardId);}
  this.db.prepare('INSERT INTO marine_chests VALUES(?,?,?)').run(receipt,identity,JSON.stringify(result));this.catchCache.delete(identity);return result;
 }
 async publish(publish){for(const row of this.db.prepare('SELECT * FROM marine_outbox').all()){await publish({identity:row.identity,cardId:row.card_id,copies:row.copies});this.db.prepare('DELETE FROM marine_outbox WHERE identity=? AND card_id=? AND copies=?').run(row.identity,row.card_id,row.copies);}}
 close(){if(this.ownsDatabase)this.db.close();}
}
