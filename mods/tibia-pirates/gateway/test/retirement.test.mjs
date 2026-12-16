import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const root=new URL('../../../../',import.meta.url);
const read=file=>fs.readFileSync(new URL(file,root),'utf8');
test('retired modes have no runtime, protocol handlers, builder entry, or deploy service',()=>{
  for(const file of ['mods/guild-wars','mods/harbor','mods/ship-wars','mods/fishing','client/modules/tw_guildwars','server/data-overlay/lib/tibiaweb/glue/guildwars.lua','server/data-overlay/lib/tibiaweb/glue/shipyard.lua','mods/tibia-pirates/naval/web/shipyard.html'])assert.equal(fs.existsSync(new URL(file,root)),false,file);
  assert.equal(fs.existsSync(new URL('server/data-overlay/lib/tibiaweb/glue/runtime.lua',root)),false);
  assert.doesNotMatch(read('server/data-overlay/lib/tibiaweb/protocol.lua'),/M\.CLIENT\["(?:wars|shipyard|harbor)\./);
});
test('TFS cosmetic entitlements match the shared naval catalog without a builder dependency',async()=>{
  const {cosmeticCatalog}=await import('../../naval/src/cosmetics.mjs');
  const catalog=JSON.parse(read('mods/tibia-pirates/naval/assets/catalog.json'));
  assert.deepEqual(JSON.parse(read('server/data-overlay/pirates/cosmetics.json')),cosmeticCatalog(catalog));
});

test('authoring tools resolve inside the consolidated module',()=>{
  for(const area of ['naval','fishing'])for(const file of fs.readdirSync(new URL(`mods/tibia-pirates/${area}/scripts/`,root))){
    if(!/\.(mjs|py|lua)$/.test(file))continue;
    const source=read(`mods/tibia-pirates/${area}/scripts/${file}`);
    assert.doesNotMatch(source,/mods\/(?:ship-wars|fishing)\//,file);
    assert.doesNotMatch(source,/join\(root,'mods','ship-wars'/,file);
  }
  assert.equal(fs.existsSync(new URL('deploy',root)),false);
});
