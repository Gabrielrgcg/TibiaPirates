import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

test('surface worker starts and compiles without importing the browser renderer graph',()=>{
 const worker=new URL('../src/surface-worker.mjs',import.meta.url).href;
 const result=spawnSync(process.execPath,['--input-type=module','--eval',`
  import {registerHooks} from 'node:module';
  registerHooks({load(url,context,next){if(url.endsWith('/naval/src/renderer.mjs'))throw Error('Worker imported browser renderer');return next(url,context);}});
  let ready=false;globalThis.postMessage=data=>{ready=Boolean(data.ready)};
  await import(${JSON.stringify(worker)});globalThis.onmessage({data:{models:{}}});
  if(!ready)throw Error('Worker did not initialize geometry');
 `],{encoding:'utf8',timeout:15000});
 assert.equal(result.status,0,result.stderr||String(result.error));
});
