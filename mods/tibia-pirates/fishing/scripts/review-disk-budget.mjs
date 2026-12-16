import {readdir,stat} from 'node:fs/promises';import {resolve} from 'node:path';
export async function directoryBytes(path){
 try{let n=0;for(const e of await readdir(path,{withFileTypes:true})){const p=resolve(path,e.name);if(e.isDirectory())n+=await directoryBytes(p);else try{n+=(await stat(p)).size;}catch(error){if(error.code!=='ENOENT')throw error;}}return n;}
 catch(error){if(error.code==='ENOENT')return 0;throw error;}
}
export function watchReviewBudget(path,browser,report,limit=30*1048576){
 const timer=setInterval(()=>void directoryBytes(path).then(n=>{report.artifactBytes=n;if(n>limit){report.budgetExceeded=n;void browser.close();}}).catch(error=>{report.monitorError=error.message;void browser.close();}),5000);
 return ()=>clearInterval(timer);
}
