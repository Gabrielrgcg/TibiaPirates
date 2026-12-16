import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

export interface WorldTicketClaims {version:1;aud:'pirates-world';account:string;scope:'manage'|'world'|'game';characterId?:string;profileId?:string;nonce:string;iat:number;exp:number;}
const PREFIX='tw1w';
export function mintWorldTicket(input:Pick<WorldTicketClaims,'account'|'scope'> & Partial<Pick<WorldTicketClaims,'characterId'|'profileId'>>,secret:string,now:number):string{
 if(secret.length<32||!Number.isSafeInteger(now)||!input.account||input.account.length>160||!['manage','world','game'].includes(input.scope))throw Error('Invalid world ticket issuer.');
 const claims:WorldTicketClaims={version:1,aud:'pirates-world',...input,nonce:randomBytes(16).toString('hex'),iat:now,exp:now+90},body=Buffer.from(JSON.stringify(claims)).toString('base64url'),head=PREFIX+'.'+body;
 return head+'.'+createHmac('sha256',secret).update(head).digest('base64url');
}
export function verifyWorldTicket(token:string,secret:string,now:number):WorldTicketClaims|null{
 if(typeof token!=='string'||token.length>2048||secret.length<32)return null;
 const parts=token.split('.');if(parts.length!==3||parts[0]!==PREFIX||!parts.slice(1).every(s=>/^[A-Za-z0-9_-]+$/.test(s)))return null;
 const want=createHmac('sha256',secret).update(parts[0]+'.'+parts[1]).digest(),given=Buffer.from(parts[2]!, 'base64url');if(want.length!==given.length||!timingSafeEqual(want,given))return null;
 try{const c=JSON.parse(Buffer.from(parts[1]!,'base64url').toString()) as WorldTicketClaims;
  if(c.version!==1||c.aud!=='pirates-world'||typeof c.account!=='string'||!c.account||c.account.length>160||!['manage','world','game'].includes(c.scope)||!Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||c.exp-c.iat!==90||c.iat>now||c.exp<=now||!/^[a-f0-9]{32}$/.test(c.nonce)||[c.characterId,c.profileId].some(s=>s!==undefined&&(typeof s!=='string'||s.length>100)))return null;return c;
 }catch{return null;}
}
