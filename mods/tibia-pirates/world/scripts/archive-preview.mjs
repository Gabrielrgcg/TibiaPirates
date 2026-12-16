import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

/** Snapshot legacy preview careers online, including committed WAL contents, without migrating them. */
export async function archivePreviewSaves(source,destination){
 await mkdir(destination,{recursive:false});const files=[];
 for(const name of (await readdir(source)).filter(name=>/^[a-zA-Z0-9_-]+\.sqlite$/.test(name)).sort()){
  const db=new DatabaseSync(join(source,name),{readOnly:true});try{await backup(db,join(destination,name));}finally{db.close();}
  const bytes=await readFile(join(destination,name)),check=new DatabaseSync(join(destination,name),{readOnly:true});try{if(check.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Invalid archived database: '+name);}finally{check.close();}
  files.push({name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 }
 if(!files.length)throw Error('No preview saves were found.');const manifest={version:1,createdAt:new Date().toISOString(),files};await writeFile(join(destination,'archive.json'),JSON.stringify(manifest,null,2));return manifest;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){if(!process.argv[2]||!process.argv[3])throw Error('Usage: archive-preview.mjs SOURCE NEW_ARCHIVE_DIRECTORY');console.log(JSON.stringify(await archivePreviewSaves(resolve(process.argv[2]),resolve(process.argv[3]))));}
