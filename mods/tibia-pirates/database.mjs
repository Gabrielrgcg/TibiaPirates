import {createRequire} from 'node:module';
import {cardForSpecies} from './naval/src/marine-cards.mjs';
export async function databaseStore(env=process.env){
  const mysql=createRequire(import.meta.url)('mysql2/promise');
  const pool=mysql.createPool({host:env.NAVAL_DB_HOST??'127.0.0.1',port:Number(env.NAVAL_DB_PORT??3306),database:env.DB_NAME??'tibiaweb',user:env.NAVAL_DB_USER??'tw_pirates',password:env.NAVAL_DB_PASSWORD,connectionLimit:4,queueLimit:64,connectTimeout:5000});
  return {
    async cardUnlocks(id){const [rows]=await pool.execute('SELECT card_id FROM naval_marine_cards WHERE player_id=?',[id]);return rows.map(r=>r.card_id);},
    async publishMarineCard({identity,cardId,copies}){if(!/^[1-9][0-9]*$/.test(identity)||!cardForSpecies(cardId)||!Number.isSafeInteger(copies)||copies<1)throw Error('Invalid marine entitlement.');await pool.execute('INSERT INTO naval_marine_cards VALUES(?,?,?) ON DUPLICATE KEY UPDATE copies=GREATEST(copies,VALUES(copies))',[identity,cardId,copies]);},
    async publishFishingResult(result){await pool.execute('INSERT IGNORE INTO naval_fishing_results(voyage_id,payload) VALUES(?,?)',[result.id,JSON.stringify(result)]);},
    async pendingFishingResults(){const [rows]=await pool.execute('SELECT voyage_id,payload FROM naval_fishing_results WHERE settled=0 LIMIT 16');return rows.map(r=>JSON.parse(r.payload));},
    async acknowledgeFishingResult(id,receipts){await pool.execute("UPDATE naval_fishing_results SET settled=1,payload=JSON_SET(payload,'$.receipts',JSON_EXTRACT(?,'$')) WHERE voyage_id=?",[JSON.stringify(receipts),id]);},
    async fishingReceipts(id){const [rows]=await pool.execute('SELECT payload FROM naval_fishing_results WHERE voyage_id=? AND settled=1',[id]);return rows[0]?JSON.parse(rows[0].payload).receipts:null;},
    async heroUnlocks(id){const [rows]=await pool.execute('SELECT hero_id FROM naval_hero_unlocks WHERE player_id=?',[id]);return rows.map(r=>r.hero_id);},
    async publishHeroUnlock({identity,heroId}){if(!/^[1-9][0-9]*$/.test(identity)||!['nix','sile','rask','brakka','captain-veyr'].includes(heroId))throw Error('Invalid character unlock.');await pool.execute('INSERT IGNORE INTO naval_hero_unlocks(player_id,hero_id,unlocked_at) VALUES(?,?,?)',[identity,heroId,Math.floor(Date.now()/1000)]);},
    async authorize(id,token){const [rows]=await pool.execute("SELECT t.character_data FROM naval_tickets t JOIN naval_matches m ON m.id=t.match_id WHERE t.match_id=? AND t.token=? AND t.expires_at>? AND m.status IN ('boarding','running')",[id,token,Math.floor(Date.now()/1000)]);return rows[0]?JSON.parse(rows[0].character_data):null;},
    async match(id){const [rows]=await pool.execute('SELECT status,payload FROM naval_matches WHERE id=?',[id]);return rows[0]?{...JSON.parse(rows[0].payload),status:rows[0].status}:null;},
    async running(id){await pool.execute("UPDATE naval_matches SET status='running' WHERE id=? AND status='boarding'",[id]);},
    async complete(record){await pool.execute("UPDATE naval_matches SET status=?,finished_at=?,payload=? WHERE id=? AND status IN ('boarding','running')",[record.status,record.finishedAt,JSON.stringify(record),record.id]);},
    async heartbeat(){await pool.execute("INSERT INTO naval_host_health(host_id,seen_at) VALUES('public',?) ON DUPLICATE KEY UPDATE seen_at=VALUES(seen_at)",[Math.floor(Date.now()/1000)]);},
    async recover(){await pool.execute("UPDATE naval_host_health SET seen_at=0 WHERE host_id='public'");await pool.execute("UPDATE naval_matches SET status='cancelled',finished_at=UNIX_TIMESTAMP(),payload=JSON_SET(payload,'$.status','cancelled','$.reason','Naval host restarted') WHERE status IN ('boarding','running')");},
    async authorizeProfile(token){if(!/^[a-f0-9]{64}$/.test(token??''))return null;const [rows]=await pool.execute('SELECT character_data FROM naval_profile_tickets WHERE token=? AND expires_at>?',[token,Math.floor(Date.now()/1000)]);return rows[0]?JSON.parse(rows[0].character_data):null;},
    async authorizeExpedition(token){if(!/^[a-f0-9]{64}$/.test(token??''))return null;const [rows]=await pool.execute('SELECT character_data FROM naval_expeditions WHERE token=? AND expires_at>?',[token,Math.floor(Date.now()/1000)]);return rows[0]?JSON.parse(rows[0].character_data):null;},
    async touchExpedition(token){const now=Math.floor(Date.now()/1000);const [result]=await pool.execute('UPDATE naval_expeditions SET expires_at=? WHERE token=? AND expires_at>?',[now+60,token,now]);return result.affectedRows>0;},
    async authorizeArcade(token){if(!/^[a-f0-9]{64}$/.test(token??''))return null;const [rows]=await pool.execute('SELECT character_data FROM naval_arcade_sessions WHERE token=? AND expires_at>?',[token,Math.floor(Date.now()/1000)]);return rows[0]?JSON.parse(rows[0].character_data):null;},
    async touchArcade(token){const now=Math.floor(Date.now()/1000);const [result]=await pool.execute('UPDATE naval_arcade_sessions SET expires_at=? WHERE token=? AND expires_at>?',[now+60,token,now]);return result.affectedRows>0;},
    async close(){await pool.end();}
  };
}
