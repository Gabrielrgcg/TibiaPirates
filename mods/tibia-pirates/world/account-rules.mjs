import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

/** Compile our existing account rules without maintaining a second implementation. */
export async function loadAccountRules(){
 return compileAccountRules();
}
export async function compileAccountRules({write=false}={}){
 const root=resolve(import.meta.dirname,'../../..'),require=createRequire(resolve(root,'package.json'));
 const result=await require('esbuild').build({stdin:{contents:`
  export {hashPassword,verifyPassword,DUMMY_HASH_PROMISE} from './services/account/src/password.ts';
  export {validateCharacterName,generateCharacterName} from './services/account/src/names.ts';
  export {normalizeAccountName} from './services/account/src/accountName.ts';
  export {checkPassword} from './services/account/src/passwordPolicy.ts';
  export {signToken,verifyToken,tokenHash} from './services/account/src/sessionToken.ts';
  export {lockDuration,FAILURE_WINDOW_SEC} from './services/account/src/loginThrottle.ts';
  export {normalizeEmail} from './services/account/src/email.ts';
  export {mintWorldTicket,verifyWorldTicket} from './services/account/src/worldTicket.ts';
 `,resolveDir:root,sourcefile:'shared-account-rules.ts'},bundle:true,platform:'node',format:'esm',target:'node24',write,outfile:resolve(import.meta.dirname,'.generated/account-rules.mjs')});
 if(write)return;
 const source=result.outputFiles[0].text,directory=resolve(root,'build/pirates-account-rules'),path=resolve(directory,createHash('sha256').update(source).digest('hex')+'.mjs');mkdirSync(directory,{recursive:true});
 if(!existsSync(path))writeFileSync(path,source);return import(pathToFileURL(path).href);
}
export const accountRules=await loadAccountRules();
