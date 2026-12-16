import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {accountRules as rules} from './account-rules.mjs';

const hex=()=>randomBytes(16).toString('hex');
export class LocalAccounts{
 constructor(path,{secret,now=()=>Math.floor(Date.now()/1000)}={}){
  if(typeof secret!=='string'||secret.length<32)throw Error('A persistent local session secret is required.');this.secret=secret;this.now=now;this.db=new DatabaseSync(path);
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,email TEXT NOT NULL,hash TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS sessions(jti TEXT PRIMARY KEY,family TEXT NOT NULL,claims TEXT NOT NULL,hash TEXT NOT NULL,started INTEGER NOT NULL,rotated INTEGER,successor TEXT,revoked INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS failures(name TEXT PRIMARY KEY,attempts INTEGER NOT NULL,last INTEGER NOT NULL,locked INTEGER NOT NULL);
  `);
 }
 async create(input){
  if(!input||Object.keys(input).some(k=>!['account','password','email'].includes(k)))throw Error('Invalid account request.');
  const name=rules.normalizeAccountName(input.account),email=input.email?rules.normalizeEmail(input.email):'';
  if(!name||typeof input.password!=='string'||!rules.checkPassword(input.password).valid||email===null)throw Error('Choose a valid account name, email and password of 6–128 characters.');
  const hash=await rules.hashPassword(input.password);
  try{const result=this.db.prepare('INSERT INTO accounts(name,email,hash) VALUES(?,?,?)').run(name,email,hash);return {id:Number(result.lastInsertRowid),name,email};}catch(error){if(error.code?.startsWith('ERR_SQLITE')&&/UNIQUE/.test(error.message))throw Error('Account name is unavailable.');throw error;}
 }
 async login({account,password}){
  if(typeof account!=='string'||account.length>254||typeof password!=='string'||password.length>128)throw Error('Invalid credentials.');
  const name=account.trim().normalize('NFC').toLowerCase(),now=this.now();
  this.db.exec('BEGIN IMMEDIATE');try{const old=this.db.prepare('SELECT * FROM failures WHERE name=?').get(name);if(old?.locked>now)throw Error('Too many attempts. Please wait before trying again.');
   const attempts=old&&now-old.last<rules.FAILURE_WINDOW_SEC?old.attempts+1:1;this.db.prepare('INSERT INTO failures VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET attempts=excluded.attempts,last=excluded.last,locked=excluded.locked').run(name,attempts,now,now+rules.lockDuration(attempts));this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  const row=this.db.prepare('SELECT * FROM accounts WHERE name=?').get(name),valid=await rules.verifyPassword(password,row?.hash??await rules.DUMMY_HASH_PROMISE);
  if(!row||!valid)throw Error('Account name or password is not correct.');this.db.prepare('DELETE FROM failures WHERE name=?').run(name);return this.issue(row.id,hex(),now);
 }
 issue(accountId,family,started){const now=this.now(),claims={sub:accountId,jti:hex(),fam:family,iat:now,exp:now+900},token=rules.signToken(claims,this.secret);
  this.db.prepare('INSERT INTO sessions(jti,family,claims,hash,started) VALUES(?,?,?,?,?)').run(claims.jti,family,JSON.stringify(claims),rules.tokenHash(token).toString('hex'),started);return {token,expiresAt:claims.exp};
 }
 lookup(token,{rotated=false}={}){const claims=typeof token==='string'&&rules.verifyToken(token,this.secret,this.now());if(!claims)throw Error('Your session has expired. Please log in again.');const session=this.db.prepare('SELECT * FROM sessions WHERE jti=? AND hash=?').get(claims.jti,rules.tokenHash(token).toString('hex'));if(!session||session.revoked||!rotated&&session.rotated!==null)throw Error('Your session has expired. Please log in again.');return {claims,session};}
 authenticate(token){const {claims}=this.lookup(token),account=this.db.prepare('SELECT id,name,email FROM accounts WHERE id=?').get(claims.sub);if(!account)throw Error('Account not found.');return {account,subject:'local:'+account.id,expiresAt:claims.exp};}
 refresh(token){
  this.db.exec('BEGIN IMMEDIATE');let replay=false;
  try{const {claims,session}=this.lookup(token,{rotated:true}),now=this.now();if(now-session.started>=86400)replay=true;
   else if(session.rotated===null){const next=this.issue(claims.sub,session.family,session.started),successor=rules.verifyToken(next.token,this.secret,now);this.db.prepare('UPDATE sessions SET rotated=?,successor=? WHERE jti=?').run(now,successor.jti,claims.jti);this.db.exec('COMMIT');return next;}
   else if(now-session.rotated<=10){const next=this.db.prepare('SELECT claims FROM sessions WHERE jti=? AND revoked=0 AND rotated IS NULL').get(session.successor);if(next){const c=JSON.parse(next.claims);if(c.exp>now){this.db.exec('COMMIT');return {token:rules.signToken(c,this.secret),expiresAt:c.exp};}}replay=true;}
   else replay=true;
   if(replay)this.db.prepare('UPDATE sessions SET revoked=1 WHERE family=?').run(claims.fam);this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  throw Error('Session replay detected. Please log in again.');
 }
 logout(token){const {claims}=this.lookup(token);this.db.prepare('UPDATE sessions SET revoked=1 WHERE family=?').run(claims.fam);}
 close(){this.db.close();}
}
