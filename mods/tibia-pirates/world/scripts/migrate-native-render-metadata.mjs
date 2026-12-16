import {readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {backupWorld,restoreWorld} from '../backup.mjs';
import {migrateNativeRenderMetadata,migrateNativeGeometry} from '../native-migration.mjs';
import {loadCatalogueLand} from './build-data.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {attachLand} from '../../naval/src/land-world.mjs';
import {projectPlacements} from '../../local/placement-project.mjs';

const args=process.argv.slice(2),geometry=args[0]==='--geometry';if(geometry)args.shift();const unbake=args[0]==='--unbake-overrides';if(unbake)args.shift();if(unbake&&!geometry)throw Error('Unbaking overrides requires --geometry.');
const [source,oldFile,newFile,archive,destination]=args;if(!destination||args.length!==5)throw Error('Usage: migrate-native-render-metadata.mjs [--geometry [--unbake-overrides]] SOURCE_SAVE OLD_CATALOGUE NEW_CATALOGUE NEW_BACKUP NEW_RESTORED_SAVE');
const before=JSON.parse(await readFile(resolve(oldFile),'utf8')),after=JSON.parse(await readFile(resolve(newFile),'utf8'));
await backupWorld(resolve(source),resolve(archive));await restoreWorld(resolve(archive),resolve(destination));
const db=new DatabaseSync(join(resolve(destination),'world.sqlite'));
try{
 const preserved=()=>createHash('sha256').update(JSON.stringify(['world_characters','world_objects','world_receipts'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()))).digest('hex'),original=preserved();
 const land=geometry?loadCatalogueLand(dirname(resolve(newFile))):null,runtime={map:{}},placementState=unbake?projectPlacements.state(true):null;if(unbake)attachLand(runtime,loadMainland({enabled:true,directory:dirname(resolve(newFile)),placementSource:()=>placementState}).profile);
 const previousDirectory=dirname(resolve(oldFile));
 const previousLand=geometry&&existsSync(join(previousDirectory,'profile.json'))?loadCatalogueLand(previousDirectory):null;
 const report=geometry?migrateNativeGeometry(db,before.nativeItems,after.nativeItems,land,{runtimeLand:runtime.land,previousLand}):migrateNativeRenderMetadata(db,before.nativeItems,after.nativeItems);if(unbake&&projectPlacements.state(true).revision!==placementState.revision)throw Error('GOD overrides changed during migration.');if(preserved()!==original)throw Error('Native migration changed gameplay data.');if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Migrated database failed integrity check.');
 await writeFile(join(resolve(destination),'native-migration.json'),JSON.stringify({...report,preservedGameplaySha256:original},null,2));console.log(JSON.stringify({...report,originalSaveUnchanged:true}));
}finally{db.close();}
