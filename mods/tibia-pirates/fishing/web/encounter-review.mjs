const stages=[['hidden','Hidden blur'],['darkening','Darkening water'],['tentacles','Tentacle assault'],['emerging','Kraken rising'],['revealed','Kraken surfaced'],['retreat','Retreat'],['return','Return']];
export async function mountEncounterReview(game){
 const status=await fetch('/api/status').then(r=>r.json());if(!status.development)return;
 const leviathan=game.state.creatures.some(c=>c.serpentine),linked=game.state.encounters.some(e=>e.rigged),choices=leviathan?[['swimming','Reset Leviathan'],['diving','Deep dive'],['warning','Impact warning'],['airborne','Airborne'],['landing','Head-first descent'],['impact','Impact']]:[['opening','Reset 3 opening arms'],['linked','Reset linked Kraken'],['warning','Grab warnings'],['grabs','Boat + player holds'],['throw-ship','Throw through ship'],['throw-sea','Throw across sea'],...(!linked?stages:[])];
 if(leviathan){game.renderer.zoom=.45;game.renderer.pan.x=18;}
 if(linked){game.renderer.zoom=.5;game.renderer.pan.x=8;}
 if(!leviathan)choices.push(['rescue','Rescue carried player']);
 const panel=document.createElement('aside');panel.className='dw-encounter-review';panel.setAttribute('aria-label','Local encounter review');
 panel.innerHTML='<b>LOCAL ENCOUNTER REVIEW</b><span data-review-status>Cast off first, then choose a stage.</span><div>'+choices.map(([id,label])=>`<button data-review-stage="${id}">${label}</button>`).join('')+'<button data-review-play>Pause</button></div>';
 const style=document.createElement('style');style.textContent='.dw-encounter-review{position:fixed;right:18px;bottom:72px;width:270px;background:#0b182af0;border:1px solid #9278a4;border-radius:6px;padding:12px;z-index:90;color:#eee4f4;font:11px/1.4 system-ui}.dw-encounter-review b{display:block;font-size:10px;letter-spacing:.1em}.dw-encounter-review span{display:block;color:#b8a9c7;margin:5px 0 9px}.dw-encounter-review div{display:grid;grid-template-columns:1fr 1fr;gap:5px}.dw-encounter-review button{background:#2a283b;border:1px solid #5c5273;border-radius:4px;padding:6px;color:#e9deef;cursor:pointer;font:inherit}';
 document.head.append(style);document.body.append(panel);let paused=false;
 if(status.experimentalCameras){
  const sky=document.createElement('label');sky.innerHTML='Perspective sky <select data-sky-mode aria-label="Perspective sky"><option value="auto">Auto · voyage time/weather</option><option value="day">Day</option><option value="night">Night</option><option value="storm">Storm</option></select>';panel.append(sky);
  sky.querySelector('select').addEventListener('change',event=>{game.renderer.skyMode=event.target.value;});
  const diagnostics=document.createElement('details');diagnostics.innerHTML='<summary>Camera diagnostics</summary><output data-camera-stats>Choose a perspective view to measure it.</output><button data-camera-loss>Test graphics-loss fallback</button>';panel.append(diagnostics);
  game.renderer.onCameraFrame=stats=>{diagnostics.querySelector('output').textContent=`Scene CPU p50/p95 ${stats.frameP50.toFixed(1)}/${stats.frameP95.toFixed(1)} ms · ${stats.samples} frames · ${stats.drawCalls} draws · ${stats.triangles} triangles · ${stats.geometries} geometries · ${stats.textures} textures · ${(stats.instanceBytes/1048576).toFixed(2)} MiB instance buffers · Sky ${stats.sky}${stats.shipTracking?' · Tracking home ship':''}`;};
  diagnostics.querySelector('button').addEventListener('click',()=>game.renderer.perspective?.renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext());
 }
 panel.addEventListener('click',async event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.hasAttribute('data-camera-loss'))return;
  try{
   if(button.hasAttribute('data-review-play')){paused=!paused;await game.transport.command('development',{action:'pause',paused});button.textContent=paused?'Play':'Pause';}
   else{await game.transport.command('development',{action:leviathan?'leviathan':'kraken',stage:button.dataset.reviewStage});if(button.dataset.reviewStage==='opening')game.renderer.zoom=.8;if(button.dataset.reviewStage==='linked')game.renderer.zoom=.5;paused=true;panel.querySelector('[data-review-play]').textContent='Play';}
   panel.querySelector('[data-review-status]').textContent=paused?'Paused at the real server state.':'Running normal server combat.';
  }catch(error){panel.querySelector('[data-review-status]').textContent=error.message;}
 });
}
