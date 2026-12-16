import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BOUNTY_ACTS,DIFFICULTIES,encounterQuote} from '../src/bounty-rules.mjs';
import {BountyStore} from '../src/bounty-store.mjs';

test('six ascending encounters: five single captains then their entire crew',()=>{
  assert.equal(BOUNTY_ACTS.length,6);
  assert.deepEqual(BOUNTY_ACTS.map(a=>a.villains.length),[1,1,1,1,1,5]);
  assert.equal(new Set(BOUNTY_ACTS.slice(0,5).flatMap(a=>a.villains)).size,5);
  for(const difficulty of Object.keys(DIFFICULTIES)){
    const quotes=BOUNTY_ACTS.map((_,i)=>encounterQuote(i,difficulty));
    for(let i=1;i<6;i++)assert.ok(quotes[i].gold>quotes[i-1].gold);
    for(const q of quotes)assert.equal(q.gold%50,0);
  }
});
test('harder quotes reflect larger actual health and faster physical weapon reload',()=>{
  for(let i=0;i<6;i++){
    const quotes=['story','standard','nightmare'].map(d=>encounterQuote(i,d));
    for(let j=1;j<3;j++){
      assert.ok(quotes[j].hullHp>quotes[j-1].hullHp);
      assert.ok(quotes[j].crewHp>quotes[j-1].crewHp);
      assert.ok(quotes[j].reloadRate>quotes[j-1].reloadRate);
      assert.ok(quotes[j].gold>quotes[j-1].gold);
    }
  }
  assert.throws(()=>encounterQuote(6));assert.throws(()=>encounterQuote(0,'free-money'));
  for(const invalid of ['__proto__','constructor','toString',null])assert.throws(()=>encounterQuote(0,invalid));
});
test('ledger rejects locked acts, ignores supplied prices, and pays a clear only once',()=>{
  const store=new BountyStore();
  try{
    assert.throws(()=>store.clear('player',1,'standard'));
    const first=store.clear('player',0,'standard',999999);
    assert.equal(first.paid,encounterQuote(0,'standard').gold);
    assert.equal(first.newAchievement,true);
    assert.equal(store.clear('player',0,'standard').paid,0);
    const harder=store.clear('player',0,'nightmare');
    assert.equal(harder.paid,encounterQuote(0,'nightmare').gold-first.paid);
    assert.equal(harder.newAchievement,false);
    assert.equal(store.load('player').gold,encounterQuote(0,'nightmare').gold);
    assert.equal(store.load('other').gold,0);
    for(let i=1;i<6;i++)store.clear('player',i,'standard');
    assert.equal(store.load('player').achievements.length,6);
    assert.equal(store.load('player').unlocked,5);
  }finally{store.close();}
});
