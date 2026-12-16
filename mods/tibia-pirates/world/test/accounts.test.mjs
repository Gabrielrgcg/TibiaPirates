import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalAccounts} from '../accounts.mjs';
import {mintWorldTicket,verifyWorldTicket} from '../tickets.mjs';

test('local accounts use shared password and session rules with rotation and revocation',async()=>{
 let now=100;const accounts=new LocalAccounts(':memory:',{secret:'s'.repeat(64),now:()=>now});try{
  await accounts.create({account:'Test.Captain',password:'correct horse',email:''});
  await assert.rejects(()=>accounts.login({account:'test.captain',password:'wrong horse'}),/password|credentials/i);
  const session=await accounts.login({account:'test.captain',password:'correct horse'});assert.equal(accounts.authenticate(session.token).account.name,'Test.Captain');
  const rotated=accounts.refresh(session.token);assert.notEqual(rotated.token,session.token);assert.deepEqual(accounts.refresh(session.token),rotated);
  now+=11;assert.throws(()=>accounts.refresh(session.token),/expired|replay/i);assert.throws(()=>accounts.authenticate(rotated.token),/expired/i);
 }finally{accounts.close();}
});

test('world tickets have a separate audience, bounded lifetime and signed ownership',()=>{
 const secret='s'.repeat(64),ticket=mintWorldTicket({account:'camp:test:1',scope:'world',characterId:'character-one'},secret,100);
 assert.equal(verifyWorldTicket(ticket,secret,101).account,'camp:test:1');assert.equal(verifyWorldTicket(ticket,secret,191),null);
 assert.equal(verifyWorldTicket(ticket+'x',secret,101),null);assert.equal(verifyWorldTicket(ticket,'x'.repeat(64),101),null);
});
