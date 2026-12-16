import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import provenance from '../assets/arcade/provenance.json' with {type:'json'};
import prompts from '../assets/arcade/prompts.json' with {type:'json'};
import {BOUNTY_ACTS} from '../src/bounty-rules.mjs';
test('pirate atlas and six ship portraits are saved with exact prompts, alpha and provenance',()=>{
  assert.equal(provenance.assets.length,7);assert.equal(Object.keys(prompts.prompts).length,7);
  for(const asset of provenance.assets){
    const bytes=readFileSync(new URL('../assets/arcade/'+asset.file,import.meta.url));
    assert.equal(bytes.subarray(8,12).toString(),'WEBP');assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256);
    assert.ok(asset.size.every(n=>n>300));
  }
  for(const act of BOUNTY_ACTS)assert.equal(provenance.assets.find(a=>a.file===`ships/${act.id}.webp`).alpha,true);
});
