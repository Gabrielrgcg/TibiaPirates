import {BOUNTY_ACTS} from './naval/src/bounty-rules.mjs';
const difficulties={story:0,standard:1,nightmare:2};
/** Read-only captain overview: opening home never creates a campaign or career. */
export function arcadeProfile(store,identity){
 if(!store)return null;
 const saves=store.db.prepare('SELECT slot,data FROM bounty_campaigns WHERE identity=? ORDER BY slot').all(String(identity));
 const medals=new Map(store.db.prepare('SELECT act,difficulty FROM bounty_clears WHERE identity=?').all(String(identity)).filter(row=>BOUNTY_ACTS[row.act]).map(row=>{const act=BOUNTY_ACTS[row.act];return [act.id,{id:act.id,title:act.achievement,difficulty:row.difficulty}];}));
 for(const row of saves)for(const medal of JSON.parse(row.data).achievements??[]){
  const previous=medals.get(medal.id);
  if(!previous||(difficulties[medal.difficulty]??0)>(difficulties[previous.difficulty]??0))medals.set(medal.id,medal);
 }
 return {saves:saves.map(row=>{const data=JSON.parse(row.data);return {slot:row.slot,gold:data.gold,unlocked:data.unlocked,updatedAt:data.updatedAt};}),medals:[...medals.values()].map(({id,title,difficulty})=>({id,title,difficulty}))};
}
export function fishingProfile(store,identity){
 const row=store.db.prepare('SELECT coins,voyages FROM careers WHERE identity=?').get(store.wallet(identity));
 return {coins:row?.coins??0,voyages:row?.voyages??0,catchCollection:store.marine.catches(identity),cards:store.marine.collection(identity)};
}
export function profileReadLimit(){
 const requests=new Map();
 return req=>{const key=req.socket.remoteAddress,time=Date.now();let entry=requests.get(key);if(!entry||time-entry.time>=60000){if(requests.size>=1024)requests.delete(requests.keys().next().value);entry={time,count:0};requests.set(key,entry);}return ++entry.count<=60;};
}
