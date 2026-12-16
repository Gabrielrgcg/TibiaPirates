import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {BOUNTY_ACTS,encounterQuote} from '../src/bounty-rules.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve('mods/tibia-pirates/naval/assets/bounties/posters'),scratch=resolve('build/bounty-export');
await mkdir(output,{recursive:true});await mkdir(scratch,{recursive:true});
const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store}),address=await app.listen(0),browser=await reviewBrowser(scratch);
try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1536,height:2048,deviceScaleFactor:1,mobile:false});
  await browser.navigate(`http://127.0.0.1:${address.port}/web/bounty-gallery.html`);
  await browser.wait(()=>browser.evaluate("document.querySelectorAll('.bounty-poster').length===6 && [...document.images].every(i=>i.complete&&i.naturalWidth>0)"));
  await browser.evaluate("document.querySelector('header').style.display='none';document.body.style.padding='0';document.querySelector('#posters').style.cssText='display:block;width:1536px;margin:0';document.querySelectorAll('.bounty-poster').forEach(p=>p.style.display='none')");
  const entries=[];
  for(let i=0;i<BOUNTY_ACTS.length;i++){
    const id=BOUNTY_ACTS[i].id;
    await browser.evaluate(`document.querySelectorAll('.bounty-poster').forEach(p=>p.style.display='none');document.querySelector('#poster-${id}').style.display='block'`);
    const image=await browser.send('Page.captureScreenshot',{format:'webp',quality:96,clip:{x:0,y:0,width:1536,height:2048,scale:1},captureBeyondViewport:true});
    await writeFile(resolve(output,id+'.webp'),Buffer.from(image.data,'base64'));
    entries.push({id,width:1536,height:2048,quote:encounterQuote(i)});
    console.log('Exported '+id);
  }
  await writeFile(resolve(output,'manifest.json'),JSON.stringify({recipe:'Live bountyPoster DOM + generated parchment + unchanged source concept sheets; Chromium Page.captureScreenshot WebP quality 96, 1536 x 2048. Runtime uses live text for other difficulties.',entries},null,2)+'\n');
}finally{await browser.close();await app.close();store.close();}
