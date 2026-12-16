import {readFile,writeFile,mkdir,rename,unlink} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import opentype from 'opentype.js';
import {PNG} from 'pngjs';

// This is the edubart overlay pin in third_party/UPSTREAMS.lock. Keep the
// individual digests so the local checkout and container package are identical.
const revision='dab86e610991092fe8b2471f7de55a7c986b3cd2';
const direct=process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url;
const source=resolve((direct?process.argv[2]:undefined)??fileURLToPath(new URL('../../../../third_party/otclient-classic/',import.meta.url)));
const output=fileURLToPath(new URL('../.generated/skin/',import.meta.url));
const files=JSON.parse(await readFile(new URL('classic-skin-files.json',import.meta.url),'utf8'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
for(const [name,expected] of Object.entries(files)){
 const path=resolve(output,name);
 try{if(hash(await readFile(path))===expected)continue;}catch(error){if(error.code!=='ENOENT')throw error;}
 let bytes;
 try{bytes=await readFile(resolve(source,name));}catch(error){
  if(error.code!=='ENOENT')throw error;
  const response=await fetch('https://raw.githubusercontent.com/edubart/otclient/'+revision+'/'+name,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Classic skin unavailable: '+name+' ('+response.status+')');
  bytes=Buffer.from(await response.arrayBuffer());
 }
 if(hash(bytes)!==expected)throw Error('Classic skin revision mismatch: '+name);
 await mkdir(dirname(path),{recursive:true});
 const tmp=path+'.'+randomUUID();try{await writeFile(tmp,bytes);await rename(tmp,path);}finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}

// One design pixel maps to one CSS pixel at 11px. Keep native advances and
// CP1252 mapping so HUD text remains selectable, searchable and accessible.
for(const [face,height,space,spacing] of [['monochrome',14,3,0],['rounded',16,4,-1]]){
 const path=resolve(output,face+'.otf'),stamp=path+'.sha256';
 const fingerprint=hash(Buffer.concat([await readFile(new URL(import.meta.url)),Buffer.from(files['data/fonts/verdana-11px-'+face+'_cp1252.png'])]));
 try{if((await readFile(stamp,'utf8'))===fingerprint+' '+hash(await readFile(path)))continue;}catch(e){if(e.code!=='ENOENT')throw e;}
 const image=PNG.sync.read(await readFile(resolve(output,'data/fonts/verdana-11px-'+face+'_cp1252.png')));
 const glyphs=[new opentype.Glyph({name:'.notdef',advanceWidth:400,path:new opentype.Path()})];
 const decode=new TextDecoder('windows-1252');
 for(let code=32;code<256;code++){
  const unicode=decode.decode(Uint8Array.of(code)).codePointAt(0);
  if(unicode===0xfffd)continue;
  const gx=(code-32)%(image.width/16)*16,gy=Math.floor((code-32)/(image.width/16))*16;
  const path=new opentype.Path();let edge=0;
  for(let y=0;y<height;y++){
   let run=-1;
   for(let x=0;x<=16;x++){
    const offset=4*((gy+y)*image.width+gx+x),opaque=x<16&&image.data[offset+3]>0;
    if(opaque)edge=Math.max(edge,x+1);
    if(opaque&&image.data[offset]>127){if(run<0)run=x;}
    else if(run>=0){
     const top=(11-y)*100;path.moveTo(run*100,top);path.lineTo(x*100,top);path.lineTo(x*100,top-100);path.lineTo(run*100,top-100);path.close();run=-1;
    }
   }
  }
  const advance=(code===32||code===160?space:edge||16)+spacing;
  glyphs.push(new opentype.Glyph({name:'u'+unicode.toString(16),unicode,advanceWidth:advance*100,path}));
 }
 const name='Camp '+face,font=new opentype.Font({familyName:name,styleName:'Regular',unitsPerEm:1100,ascender:1100,descender:-300,glyphs});
 const bytes=Buffer.from(font.toArrayBuffer());
 let old;try{old=await readFile(path);}catch(e){if(e.code!=='ENOENT')throw e;}
 if(!old?.equals(bytes)){const tmp=path+'.'+randomUUID();await writeFile(tmp,bytes);await rename(tmp,path);}
 await writeFile(stamp,fingerprint+' '+hash(bytes));
}
