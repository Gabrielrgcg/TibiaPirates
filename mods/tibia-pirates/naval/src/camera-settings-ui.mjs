const STORAGE_KEY='tibiacamp.naval-view.v1';

/** Shared browser preferences. Storage denial leaves usable in-memory settings. */
export function mountCameraSettings({root,renderer,canvas,release,actions=[],storageKey=STORAGE_KEY,escapeMenu=true,managedControls=false}) {
  const dialog=document.createElement('dialog');dialog.className='naval-view-settings';dialog.setAttribute('aria-label','Camera and graphics settings');
  dialog.innerHTML=`<form method="dialog"><h2>Graphics & camera</h2><p>C · Third person / P45</p><h3>View preferences</h3>
    <label>Quality <select name="quality"><option value="low">Low</option><option value="balanced">Balanced</option><option value="high">High</option></select></label>
    ${renderer.worldLights?'<label><input name="worldLighting" type="checkbox" checked> World lights and shadows</label>':''}
    <label>P45 water pixels <select name="waterPixelSize"><option value="1">Fine</option><option value="2">2 px</option><option value="3">3 px</option><option value="4">4 px</option></select></label>
    <label><input name="adaptiveWater" type="checkbox"> Adapt fine P45 water resolution</label>
    <p>Adjusts only fine water detail when frames run slowly. Manual 2–4 px water settings take priority.</p>
    <label>Vertical field of view <input name="fov" type="range" min="50" max="100" step="1"><output data-fov></output></label>
    <label>Look sensitivity <input name="sensitivity" type="range" min="0.25" max="3" step="0.05"><output data-sensitivity></output></label>
    <label><input name="invertY" type="checkbox"> Invert vertical look</label>
    <label><input name="cinematic" type="checkbox"> Automatic creature camera</label>
    <label><input name="adaptive" type="checkbox"> Adaptive resolution</label>
    <label><input name="edgeScroll" type="checkbox"> P45 edge scrolling</label>
    <p>P45: move the pointer to the sea edge to look around. Home re-centres the camera. Weapons hold your view while aiming.</p>
    <p>Quality adjusts water detail, decoration and resolution. Gameplay cues and view distance stay the same.</p>
    <button value="close">Back to sea</button></form>`;
  const style=document.createElement('style');style.textContent=`.naval-view-settings{color:#f1e4c8;background:#102b34;border:1px solid #8e784e;border-radius:8px;padding:22px;width:min(390px,calc(100vw - 48px));max-height:85vh;overflow:auto}.naval-view-settings [hidden]{display:none!important}.naval-view-settings::backdrop{background:#06151ac9}.naval-view-settings form{display:grid;gap:14px}.naval-view-settings h2{margin:0;font:24px Georgia,serif}.naval-view-settings label{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.naval-view-settings p{margin:0;color:#c1ccca;font:13px/1.5 system-ui}.naval-view-settings button,.naval-view-settings select{background:#26434b;border:1px solid #897650;color:#f1e4c8;padding:9px;border-radius:4px}.naval-view-settings input[type=range]{flex:1;min-width:100px}.naval-view-settings :focus-visible{outline:2px solid #e9bd66;outline-offset:3px}`;
  root.append(style,dialog);
  if(renderer.cardinalCamera)dialog.querySelector('form > p').textContent='C · Hold P45 3D; press again to continue to the other view.';
  if(managedControls){for(const name of ['edgeScroll','sensitivity','invertY'])dialog.querySelector(`[name="${name}"]`).closest('label').hidden=true;for(const p of dialog.querySelectorAll('p'))if(p.textContent.startsWith('P45:'))p.textContent='P45 follows your player. Change mouse and keyboard bindings under Controls.';}
  if(actions.length){const nav=document.createElement('nav');nav.setAttribute('aria-label','Voyage actions');for(const {label,action}of actions){const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=()=>{dialog.close();action();};nav.append(button);}dialog.querySelector('h3').before(nav);}
  if(!renderer.cameraController){dialog.querySelector('form > p').hidden=true;for(const key of ['fov','sensitivity','invertY','cinematic'])dialog.querySelector(`[name="${key}"]`).closest('label').hidden=true;}
  const removers=[],on=(target,event,fn,options)=>{target.addEventListener(event,fn,options);removers.push(()=>target.removeEventListener(event,fn,options));};
  try { const saved=JSON.parse(localStorage.getItem(storageKey)??'null');if(saved&&typeof saved==='object')renderer.configurePresentation(saved); } catch { /* Optional browser storage may be unavailable or contain old preferences. */ }
  function reflect(){
    for(const [key,value]of Object.entries(renderer.presentation.value)){
      const input=dialog.querySelector(`[name="${key}"]`);if(input){if(input.type==='checkbox')input.checked=value;else input.value=value;}
    }
    dialog.querySelector('[data-fov]').textContent=renderer.presentation.value.fov+'°';
    dialog.querySelector('[data-sensitivity]').textContent=renderer.presentation.value.sensitivity.toFixed(2)+'×';
  }
  reflect();
  on(document,'keydown',event=>{
    if(!escapeMenu||event.key!=='Escape'||!root.isConnected||root.hidden||event.repeat||root.querySelector('.pirates-hud'))return;
    if(!dialog.open&&document.querySelector('dialog[open]'))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(dialog.open){dialog.close();canvas.focus({preventScroll:true});}
    else{release();reflect();dialog.setAttribute('data-audio-escape-menu','');dialog.showModal();}
  },true);
  on(dialog,'input',event=>{
    const input=event.target;if(!input.name)return;
    const value=input.type==='checkbox'?input.checked:input.type==='range'||input.name==='waterPixelSize'?Number(input.value):input.value;
    renderer.configurePresentation({[input.name]:value});reflect();
    try{localStorage.setItem(storageKey,JSON.stringify(renderer.presentation.value));}catch{ /* Preferences still apply for this visit. */ }
  });
  on(dialog,'close',()=>canvas.focus({preventScroll:true}));
  on(window,'blur',release);
  on(document,'visibilitychange',()=>{if(document.hidden)release();});
  return {show(){release();reflect();dialog.removeAttribute('data-audio-escape-menu');if(!dialog.open)dialog.showModal();},get open(){return dialog.open;},dispose(){removers.forEach(fn=>fn());dialog.remove();style.remove();}};
}
