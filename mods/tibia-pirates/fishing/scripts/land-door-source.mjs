import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseLuaIdList} from '../../../../tools/otbm-slice/src/catalog.ts';
import {makeDoorPairs} from '../../naval/src/land-doors.mjs';
export function readDoorPairs(data='third_party/tfs/data'){
 const lua=readFileSync(resolve(data,'global.lua'),'latin1'),names=['closedDoors','openDoors','lockedDoors','closedExtraDoors','openExtraDoors','closedQuestDoors','openQuestDoors','closedLevelDoors','openLevelDoors'];return makeDoorPairs(Object.fromEntries(names.map(name=>[name,parseLuaIdList(lua,name)])));
}
