import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {landSurfaceItems} from '../../local/land-surface-items.mjs';import {shoreStandard} from '../../naval/src/shore-banks.mjs';import {exportShoreProfile} from '../../naval/src/shore-profile.mjs';
test('structural shoreline mismatch is rejected even after a cached identity read',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'shore-identity-'));t.after(()=>rm(directory,{recursive:true,force:true}));const revision='a'.repeat(64),profile=exportShoreProfile({width:32,inclination:45,seaLevel:0,handles:[[.25,.85],[.75,.15]]});
 await writeFile(join(directory,'manifest.json'),JSON.stringify({worldRegions:[{filename:'world.json',revision}]}));await writeFile(join(directory,'profile.json'),JSON.stringify({shoreline:shoreStandard(profile)}));await writeFile(join(directory,'world.json'),JSON.stringify({revision,shoreline:shoreStandard(profile),chunks:[]}));assert.equal(landSurfaceItems(directory).bytes,0);
 await writeFile(join(directory,'profile.json'),JSON.stringify({shoreline:shoreStandard({...profile,seaLevel:.5})}));assert.throws(()=>landSurfaceItems(directory),/shoreline.*mismatch/);
});
