import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {LuaFactory} from 'wasmoon';

for(const suite of ['selection','matchmaking'])test(`native Lua coordinator: ${suite}`,async()=>{
 const lua=await new LuaFactory().createEngine();
 try{
  for(const name of ['json','protocol','pirates']){
   const source=await readFile(new URL('../../../../server/data-overlay/lib/tibiaweb/'+name+'.lua',import.meta.url),'utf8');
   await lua.doString(`package.preload['tibiaweb.${name}']=function()\n${source}\nend`);
  }
  const source=await readFile(new URL('../../../../server/tests/pirates/'+suite+'.lua',import.meta.url),'utf8');
  await lua.doString(source);
 }finally{lua.global.close();}
});
