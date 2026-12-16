import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bindSceneryHeights} from '../scripts/scenery-heights.mjs';
import {LAND_VERTICAL_LAYOUT} from '../../naval/src/land-surfaces.mjs';

test('height binding filters unused cells, preserves authored resources and produces replay-stable matching revisions',()=>{
 const dir=mkdtempSync(join(tmpdir(),'scenery-heights-'));
 try{
  mkdirSync(join(dir,'scenery'));const revision='a'.repeat(64),files=['index.json','geometry.bin','placements.bin','p0-lit.png','p0-glow.png'];
  const index={version:1,vertical:{...LAND_VERTICAL_LAYOUT,storey:3.5},revision,origin:{x:64,y:448},pages:[{lit:'scenery/p0-lit.png',glow:'scenery/p0-glow.png',width:512,height:32}],models:[{id:2767,offset:0,length:108,vertices:3,indices:3,page:0,bounds:[0,0,0,1,2,1]}],sectors:[[0,0,0,8,1]]};
  const resources=[Buffer.from(JSON.stringify(index)),Buffer.alloc(108),Buffer.from([12,0,24,0,0,0,3,8]),Buffer.from('light'),Buffer.from('glow')];
  files.forEach((f,i)=>writeFileSync(join(dir,'scenery',f),resources[i]));
  writeFileSync(join(dir,'manifest.json'),JSON.stringify({scenery:{filename:'scenery/index.json',revision,files:files.map((f,i)=>({filename:'scenery/'+f,bytes:resources[i].length}))}}));
  const options={directory:dir,collisionRevision:'b'.repeat(64),heights:[[76,423,3,-890],[77,423,3,-890]]};
  const first=bindSceneryHeights(options),saved=JSON.parse(readFileSync(join(dir,'scenery/index.json')));
  assert.equal(first.heights,1);assert.deepEqual(saved.heights,[[76,423,3,-890]]);assert.deepEqual(saved.vertical,LAND_VERTICAL_LAYOUT);assert.equal(saved.collisionRevision,options.collisionRevision);
  const manifest=JSON.parse(readFileSync(join(dir,'manifest.json')));assert.equal(manifest.scenery.revision,saved.revision);assert.equal(manifest.scenery.files[0].bytes,readFileSync(join(dir,'scenery/index.json')).length);
  assert.deepEqual(bindSceneryHeights(options),first);
  files.slice(1).forEach((f,i)=>assert.deepEqual(readFileSync(join(dir,'scenery',f)),resources[i+1]));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
