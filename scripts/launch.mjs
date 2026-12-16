import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

process.chdir(resolve(import.meta.dirname,'..'));
const marker='node_modules/.pirates-version';
const version=createHash('sha256').update(readFileSync('package-lock.json')).update(process.platform+process.arch).digest('hex');
if(!existsSync(marker)||readFileSync(marker,'utf8')!==version){
 console.log('Installing the game dependencies…');
 const install=spawn('npm.cmd ci --no-fund --no-audit',{shell:true,stdio:'inherit',windowsHide:true});
 const result=await new Promise((ok,no)=>{install.once('error',no);install.once('exit',ok);});
 if(result!==0)throw Error('Installation failed. Check your internet connection and try again.');
 writeFileSync(marker,version);
}
if(process.env.PIRATES_SETUP==='1'){
 const {configure}=await import('./setup.mjs');
 try{await configure([]);}catch(error){console.error(error.message);process.exit(1);}
}
const {launch}=await import('../start.mjs');
const base=await launch();
spawn('explorer.exe',[base+'/'],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('Open the address above in your browser.'));
