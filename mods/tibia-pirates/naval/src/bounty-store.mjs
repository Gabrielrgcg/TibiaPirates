import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {BOUNTY_ACTS,encounterQuote} from './bounty-rules.mjs';
import {randomUUID} from 'node:crypto';
import {starterBoat,editBoat,convertBoat,requireSteeringWheel,SHIPYARD_COMMAND_FIELDS,MAX_SHIPYARD_EDITS,checkBoat} from './campaign-shipyard.mjs';
import {legacyCrew,editCrewRoster} from './campaign-crew.mjs';
import {BOSS_HERO_IDS} from './hero-entitlements.mjs';

/** Identity-scoped campaign saves; the original ledger remains intact for import. */
export class BountyStore{
  constructor(path=':memory:'){
    if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS bounty_profiles(identity TEXT PRIMARY KEY,gold INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS bounty_clears(identity TEXT NOT NULL,act INTEGER NOT NULL,ceiling INTEGER NOT NULL,difficulty TEXT NOT NULL,PRIMARY KEY(identity,act));
      CREATE TABLE IF NOT EXISTS bounty_guests(token TEXT PRIMARY KEY,identity TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bounty_campaigns(id TEXT PRIMARY KEY,identity TEXT NOT NULL,slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),revision INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL,UNIQUE(identity,slot));
      CREATE TABLE IF NOT EXISTS bounty_campaign_imports(identity TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS bounty_voyage_receipts(campaign_id TEXT NOT NULL,voyage_id TEXT NOT NULL,receipt TEXT NOT NULL,PRIMARY KEY(campaign_id,voyage_id));
      CREATE TABLE IF NOT EXISTS pirate_hero_unlocks(identity TEXT NOT NULL,hero_id TEXT NOT NULL,PRIMARY KEY(identity,hero_id));
      CREATE TABLE IF NOT EXISTS pirate_unlock_outbox(identity TEXT NOT NULL,hero_id TEXT NOT NULL,PRIMARY KEY(identity,hero_id));`);
    this.publishing=false;
    this.transaction(()=>{
      for(const row of this.db.prepare('SELECT identity,act FROM bounty_clears').all())this.grantHero(row.identity,BOUNTY_ACTS[row.act]?.id);
      for(const row of this.db.prepare('SELECT identity,data FROM bounty_campaigns').all())for(const a of JSON.parse(row.data).achievements??[])this.grantHero(row.identity,a.id);
    });
  }
  grantHero(identity,heroId){
    if(!BOSS_HERO_IDS.includes(heroId))return null;
    const inserted=this.db.prepare('INSERT OR IGNORE INTO pirate_hero_unlocks VALUES(?,?)').run(identity,heroId).changes;
    if(inserted)this.db.prepare('INSERT OR IGNORE INTO pirate_unlock_outbox VALUES(?,?)').run(identity,heroId);
    return inserted?heroId:null;
  }
  heroUnlocks(identity){return this.db.prepare('SELECT hero_id FROM pirate_hero_unlocks WHERE identity=? ORDER BY hero_id').all(identity).map(r=>r.hero_id);}
  pendingUnlocks(){return this.db.prepare('SELECT identity,hero_id AS heroId FROM pirate_unlock_outbox LIMIT 100').all();}
  async publishUnlocks(publish){
    if(this.publishing)return;this.publishing=true;
    try{for(const row of this.pendingUnlocks()){
      try{await publish(row);this.db.prepare('DELETE FROM pirate_unlock_outbox WHERE identity=? AND hero_id=?').run(row.identity,row.heroId);}
      catch{break;}
    }}finally{this.publishing=false;}
  }
  load(identity){
    this.db.prepare('INSERT OR IGNORE INTO bounty_profiles(identity) VALUES(?)').run(identity);
    const rows=this.db.prepare('SELECT act,ceiling,difficulty FROM bounty_clears WHERE identity=? ORDER BY act').all(identity);
    return {gold:this.db.prepare('SELECT gold FROM bounty_profiles WHERE identity=?').get(identity).gold,
      unlocked:Math.min(5,rows.length),achievements:rows.map(row=>({id:BOUNTY_ACTS[row.act].id,title:BOUNTY_ACTS[row.act].achievement,ceiling:row.ceiling,difficulty:row.difficulty}))};
  }
  guest(token){return token?this.db.prepare('SELECT identity FROM bounty_guests WHERE token=?').get(token)?.identity:null;}
  addGuest(token,identity){this.db.prepare('INSERT INTO bounty_guests VALUES(?,?)').run(token,identity);return identity;}
  clear(identity,index,difficulty){
    const quote=encounterQuote(index,difficulty);
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const profile=this.load(identity);
      if(index>profile.unlocked)throw Error('Complete the previous act first.');
      const prior=this.db.prepare('SELECT ceiling FROM bounty_clears WHERE identity=? AND act=?').get(identity,index);
      const paid=Math.max(0,quote.gold-(prior?.ceiling??0));
      if(!prior||paid){
        this.db.prepare('INSERT INTO bounty_clears VALUES(?,?,?,?) ON CONFLICT(identity,act) DO UPDATE SET ceiling=excluded.ceiling,difficulty=excluded.difficulty').run(identity,index,quote.gold,difficulty);
        this.db.prepare('UPDATE bounty_profiles SET gold=gold+? WHERE identity=?').run(paid,identity);
      }
      const unlockedHero=this.grantHero(identity,quote.actId);
      const result={paid,newAchievement:!prior,actId:quote.actId,unlockedHero,profile:this.load(identity)};
      this.db.exec('COMMIT');return result;
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  transaction(work){
    this.db.exec('BEGIN IMMEDIATE');
    try{const value=work();this.db.exec('COMMIT');return value;}
    catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  migrateCampaign(identity){
    if(this.db.prepare('SELECT 1 FROM bounty_campaign_imports WHERE identity=?').get(identity))return;
    this.transaction(()=>{
      const legacy=this.load(identity);
      if((legacy.gold||legacy.achievements.length)&&!this.db.prepare('SELECT 1 FROM bounty_campaigns WHERE identity=? AND slot=1').get(identity)){
        this.insertCampaign(identity,1,legacy);
      }
      this.db.prepare('INSERT INTO bounty_campaign_imports VALUES(?)').run(identity);
    });
  }
  insertCampaign(identity,slot,progress=null,width=5){
    const id=randomUUID(),data={...(progress??{gold:1500,unlocked:0,achievements:[]}),crew:progress?legacyCrew():[],boat:starterBoat(width),updatedAt:Date.now()};
    this.db.prepare('INSERT INTO bounty_campaigns(id,identity,slot,data) VALUES(?,?,?,?)').run(id,identity,slot,JSON.stringify(data));
    return this.loadCampaign(identity,id);
  }
  listCampaigns(identity){
    this.migrateCampaign(identity);
    return this.db.prepare('SELECT id FROM bounty_campaigns WHERE identity=? ORDER BY slot').all(identity).map(row=>this.loadCampaign(identity,row.id));
  }
  createCampaign(identity,slot,{replaceId=null,width=5}={}){
    if(!Number.isInteger(slot)||slot<1||slot>3)throw Error('Choose a campaign slot from 1 to 3.');
    this.migrateCampaign(identity);
    return this.transaction(()=>{
      const old=this.db.prepare('SELECT id FROM bounty_campaigns WHERE identity=? AND slot=?').get(identity,slot);
      if(old){
        if(replaceId!==old.id)throw Error('Confirm which campaign to replace.');
        this.db.prepare('DELETE FROM bounty_voyage_receipts WHERE campaign_id=?').run(old.id);
        this.db.prepare('DELETE FROM bounty_campaigns WHERE id=?').run(old.id);
      }else if(replaceId)throw Error('The campaign slot changed. Reload the saves.');
      return this.insertCampaign(identity,slot,null,width);
    });
  }
  loadCampaign(identity,id){
    const row=this.db.prepare('SELECT * FROM bounty_campaigns WHERE identity=? AND id=?').get(identity,id);
    if(!row)throw Error('Campaign not found. Reload your saves.');
    const data=JSON.parse(row.data);
    return {...data,crew:data.crew??legacyCrew(),id:row.id,slot:row.slot,revision:row.revision,heroUnlocks:this.heroUnlocks(identity)};
  }
  saveCampaign(identity,profile){
    const {id,slot,revision,heroUnlocks,...data}=profile;data.updatedAt=Date.now();
    this.db.prepare('UPDATE bounty_campaigns SET data=?,revision=revision+1 WHERE identity=? AND id=?').run(JSON.stringify(data),identity,id);
    return this.loadCampaign(identity,id);
  }
  editCampaign(identity,command){
    return this.transaction(()=>{
      const save=this.loadCampaign(identity,command.campaignId);
      if(save.revision!==command.revision)throw Error('Campaign changed. Reload before editing.');
      const batch=command.action==='shipyard-save',operations=batch?command.operations:[command];
      if(!Array.isArray(operations)||operations.length>MAX_SHIPYARD_EDITS)throw Error('Too many shipyard edits. Save your ship before continuing.');
      if(save.boat.version!==3&&operations[0]?.action!=='convert')throw Error('Preview and save the pointed-bow conversion before editing this boat.');
      let boat=save.boat,cost=0;const ids=new Map();
      for(const operation of operations){
        if(!operation||typeof operation!=='object'||!Object.hasOwn(SHIPYARD_COMMAND_FIELDS,operation.action))throw Error('Invalid shipyard edit.');
        if(batch&&Object.keys(operation).some(k=>!['action',...SHIPYARD_COMMAND_FIELDS[operation.action],...(operation.action==='buy'?['draftId']:[])].includes(k)))throw Error('Invalid shipyard edit.');
        const id='eq-'+randomUUID().replaceAll('-','').slice(0,20);
        if(operation.draftId!==undefined){if(operation.action!=='buy'||!/^draft-[1-9]\d{0,3}$/.test(operation.draftId)||ids.has(operation.draftId))throw Error('Invalid draft equipment instance.');ids.set(operation.draftId,id);}
        const edit={...operation,itemId:ids.get(operation.itemId)??operation.itemId};
        const result=edit.action==='convert'?{boat:convertBoat(boat),cost:0}:editBoat(boat,edit,id);boat=result.boat;cost+=result.cost;
        if(save.gold<cost)throw Error('Not enough campaign gold.');
      }
      requireSteeringWheel(boat);
      const checked=checkBoat(boat,{draft:true});if(!checked.ok||!checked.ready&&!checked.reason?.startsWith('Place at least one cannon'))throw Error(checked.error??checked.reason);
      return this.saveCampaign(identity,{...save,gold:save.gold-cost,boat});
    });
  }
  editCrew(identity,command){
    return this.transaction(()=>{
      const save=this.loadCampaign(identity,command.campaignId);
      if(save.revision!==command.revision)throw Error('Campaign changed. Reload before editing.');
      const {crew,cost}=editCrewRoster(save.crew,command);
      if(save.gold<cost)throw Error('Not enough campaign gold.');
      return this.saveCampaign(identity,{...save,gold:save.gold-cost,crew});
    });
  }
  clearCampaign(identity,id,index,difficulty,voyageId){
    if(typeof voyageId!=='string'||!voyageId)throw Error('A voyage receipt is required.');
    const quote=encounterQuote(index,difficulty);
    return this.transaction(()=>{
      let save=this.loadCampaign(identity,id);
      const existing=this.db.prepare('SELECT receipt FROM bounty_voyage_receipts WHERE campaign_id=? AND voyage_id=?').get(id,voyageId);
      if(existing)return {...JSON.parse(existing.receipt),profile:save};
      if(index>save.unlocked)throw Error('Complete the previous act first.');
      const prior=save.achievements.find(a=>a.id===quote.actId);
      const paid=prior?Math.max(Math.floor(quote.gold*.25),quote.gold-prior.ceiling):quote.gold;
      if(!prior)save.achievements.push({id:quote.actId,title:BOUNTY_ACTS[index].achievement,ceiling:quote.gold,difficulty});
      else if(quote.gold>prior.ceiling)Object.assign(prior,{ceiling:quote.gold,difficulty});
      const unlockedHero=this.grantHero(identity,quote.actId);
      save=this.saveCampaign(identity,{...save,gold:save.gold+paid,unlocked:Math.min(5,save.achievements.length)});
      const receipt={paid,newAchievement:!prior,actId:quote.actId,unlockedHero};
      this.db.prepare('INSERT INTO bounty_voyage_receipts VALUES(?,?,?)').run(id,voyageId,JSON.stringify(receipt));
      return {...receipt,profile:save};
    });
  }
  close(){this.db.close();}
}
