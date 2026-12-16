import test from 'node:test';import assert from 'node:assert/strict';
import {WorldStore} from '../store.mjs';import {GameProfiles} from '../game-profiles.mjs';
test('game profiles use separate persistent identities and reservations; linking never copies wallets',()=>{
 const s=new WorldStore(),p=new GameProfiles(s,{now:()=>100000}),arcade=s.profile('owner','arcade'),fishing=s.profile('owner','fishing');assert.notEqual(arcade.id,fishing.id);
 assert.equal(p.valid(arcade.id,'arcade'),false);s.acquire('owner',null,'game:arcade',100);let cookie;const entry=p.begin('owner',arcade,{setHeader(_,v){cookie=v.split(';')[0];}}),req={headers:{cookie}};
 assert.equal(p.identity(req,'arcade'),arcade.id);assert.throws(()=>p.identity(req,'fishing'),/Games/);
 assert.equal(p.authorizeCommand(req,arcade.id,'pirates.get',{}),true);assert.throws(()=>p.authorizeCommand(req,arcade.id,'pirates.create',{mode:'fishing'}),/Games|separate/);assert.throws(()=>p.authorizeCommand(req,fishing.id,'pirates.get',{}),/own|profile/);
 const linked=s.bindProfile('owner','arcade','guest:proven');assert.equal(linked.id,arcade.id);assert.equal(s.profile('owner','arcade').legacy,'guest:proven');assert.throws(()=>s.bindProfile('attacker','arcade','guest:proven'),/another/);
 assert.equal(p.valid(fishing.id,'arcade'),false);assert.equal(p.valid(arcade.id,'fishing'),false);assert.equal(p.valid('guest:proven','fishing'),false);
 p.end(req,{setHeader(){}},'owner');s.release('owner',null);assert.equal(p.valid(entry.identity,'arcade'),false);s.close();
});

test('linked careers remain independently selectable and entitlements follow the chosen career',()=>{
 const s=new WorldStore(),p=new GameProfiles(s,{now:()=>100000}),a=s.profile('owner','arcade');s.bindProfile('owner','arcade','guest:old');s.acquire('owner',null,'game:arcade',100);
 p.begin('owner',{...a,identity:a.id},{setHeader(){}});assert.equal(p.entitlement(a.id,'arcade'),a.id);assert.equal(p.entitlement('guest:old','arcade'),'guest:old');
 const naval=s.profile('owner','ship-wars');assert.equal(p.entitlement(naval.id,'arcade'),a.id);p.begin('owner',{...a,legacy:'guest:old',identity:'guest:old'},{setHeader(){}});assert.equal(p.entitlement(naval.id,'arcade'),'guest:old');s.close();
});


test('hosted scoped game cookies require HTTPS while local previews keep loopback access',()=>{const s=new WorldStore(),profile=s.profile('owner','arcade');for(const secure of [false,true]){let header;const p=new GameProfiles(s,{secure});p.begin('owner',profile,{setHeader(_,value){header=value;}});assert.equal(header.includes('; Secure'),secure);assert(header.includes('HttpOnly; SameSite=Strict'));}s.close();});
