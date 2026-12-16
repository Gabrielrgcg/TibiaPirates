import {test} from 'node:test';
import assert from 'node:assert/strict';
import {heroKit,validateHeroLoadout} from '../src/hero-loadout.mjs';
import {MARINE_CARDS,cardForSpecies} from '../src/marine-cards.mjs';
import {JUMP,advanceFlight} from '../src/airborne.mjs';
import {captureChance,captureGate,NETS} from '../../fishing/src/capture-rules.mjs';
import {normalizeStroke} from '../src/slash-gesture.mjs';
test('hero identity supplies weapons, ghosts inherit skills and utilities are singular',()=>{
 assert.equal(heroKit('rask').weapon,'pistol');assert.equal(heroKit('sile').skill,'slash');
 assert.deepEqual(validateHeroLoadout({cardId:'sea-ocean-sunfish',itemId:'net'},['sea-ocean-sunfish']),{cardId:'sea-ocean-sunfish',itemId:'net'});
 assert.throws(()=>validateHeroLoadout({cardId:'sea-kraken',itemId:'net'},[]));
 assert.throws(()=>validateHeroLoadout({itemId:'pistol'},[]));
});
test('all twenty species have a unique marine card',()=>{
 assert.equal(MARINE_CARDS.length,20);assert.equal(new Set(MARINE_CARDS.map(c=>c.id)).size,20);
 assert.equal(cardForSpecies('sea-great-white-shark').effect,'shark-form');
});
test('standard jump rises 1.2m and descent is capped',()=>{
 assert.equal(JUMP.height,1.2);
 let a={x:0,y:0,z:0,vx:0,vy:0,vz:Math.sqrt(2*JUMP.gravity*JUMP.height),baseVx:0,baseVy:0};let peak=0;
 for(let i=0;i<300;i++){a=advanceFlight(a,{x:0,y:0},1/120);peak=Math.max(peak,a.z);assert.ok(a.vz>=-6);}
 assert.ok(Math.abs(peak-JUMP.height)<.02);
});
test('capture permits healthy small fish, exhaustion-only giants and caps extra nets',()=>{
 const c={length:2,hp:180,maxHp:180,stamina:90,maxStamina:90,maxForce:180};
 assert.equal(captureGate(c),null);assert.ok(captureChance(c,[NETS.basic])>.5);
 const giant={...c,length:15,maxForce:2400};assert.match(captureGate(giant),/Exhaust/);
 giant.stamina=0;assert.equal(captureGate(giant),null);
 assert.ok(captureChance(giant,[NETS.superior])>captureChance(giant,[NETS.basic]));
 assert.equal(captureChance(c,Array(20).fill(NETS.basic)),captureChance(c,Array(3).fill(NETS.basic)));
 assert.equal(captureChance({...c,hp:0},[NETS.basic]),0);
});
test('gesture normalization bounds arbitrary input and preserves a curved shape',()=>{
 const stroke=normalizeStroke([{x:0,y:0},{x:100,y:80},{x:300,y:0}]);
 assert.equal(stroke.length,32);assert.ok(stroke.some(p=>p.y>0));
 assert.ok(stroke.every(p=>Number.isFinite(p.x)&&Math.abs(p.x)<=3&&Math.abs(p.y)<=3));
 assert.equal(normalizeStroke([{x:Infinity,y:0}]).length,32);
});
