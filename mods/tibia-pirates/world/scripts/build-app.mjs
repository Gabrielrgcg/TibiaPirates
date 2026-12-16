import {compileAccountRules} from '../account-rules.mjs';
import {buildWorldPortal} from '../portal.mjs';
import {createLocalLobby} from '../../local/lobby.mjs';
import {resolve} from 'node:path';
import {cp,mkdir} from 'node:fs/promises';
await compileAccountRules({write:true});await buildWorldPortal(resolve('mods/tibia-pirates/world/.generated/ui'));
const directory=resolve('build/pirates-app');await createLocalLobby(directory);await mkdir('mods/tibia-pirates/local/.generated',{recursive:true});await cp(resolve(directory,'lobby'),resolve('mods/tibia-pirates/local/.generated/ui'),{recursive:true});
