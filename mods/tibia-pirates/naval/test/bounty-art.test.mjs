import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {BOUNTY_ACTS,encounterQuote} from '../src/bounty-rules.mjs';
import provenance from '../assets/bounties/provenance.json' with {type:'json'};
import posters from '../assets/bounties/posters/manifest.json' with {type:'json'};

test('all campaign art has complete provenance and unchanged content hashes',()=>{
  assert.equal(provenance.assets.length,19);
  for(const asset of provenance.assets){
    const data=readFileSync(new URL('../assets/bounties/'+asset.file,import.meta.url));
    assert.equal(data.subarray(0,4).toString(),'RIFF',asset.file);
    assert.equal(data.subarray(8,12).toString(),'WEBP',asset.file);
    assert.equal(createHash('sha256').update(data).digest('hex'),asset.sha256,asset.file);
  }
  for(const act of BOUNTY_ACTS){
    const medal=provenance.assets.find(a=>a.file===`achievements/${act.id}.webp`);
    assert.deepEqual(medal.size,[512,512]);assert.equal(medal.alpha,true);
    if(act.villains.length===1)assert.deepEqual(provenance.assets.find(a=>a.file===`concepts/${act.id}.webp`).size,[1536,1024]);
  }
});
test('six finished posters retain the current exact Standard bounties',()=>{
  assert.equal(posters.entries.length,6);
  for(let i=0;i<6;i++){
    assert.equal(posters.entries[i].id,BOUNTY_ACTS[i].id);
    assert.deepEqual(posters.entries[i].quote,encounterQuote(i));
    assert.deepEqual(provenance.assets.find(a=>a.file===`posters/${BOUNTY_ACTS[i].id}.webp`).size,[1536,2048]);
  }
});
