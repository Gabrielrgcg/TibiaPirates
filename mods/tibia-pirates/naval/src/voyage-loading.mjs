export function mountVoyageLoading(parent,onExit){
 const overlay=document.createElement('section');overlay.className='voyage-loading';overlay.setAttribute('role','status');overlay.setAttribute('aria-live','polite');
 overlay.style.cssText='position:fixed;inset:0;z-index:200;display:grid;place-items:center;background:radial-gradient(ellipse at center,#12343e,#03131d 80%);color:#ead7aa;text-align:center';
 overlay.innerHTML='<div style="width:min(420px,85vw);padding:38px 32px;border:1px solid #9c8050;background:#061b26;box-shadow:0 12px 60px #0009"><small style="letter-spacing:.28em">TIBIA PIRATES</small><h1 style="font:30px Georgia;margin:20px 0">Loading voyage</h1><p data-stage style="font:15px Georgia;min-height:24px"></p><progress max="6" value="0" style="width:100%;accent-color:#cbaa6c;height:14px"></progress><button type="button" style="margin-top:26px;padding:8px 24px;color:inherit;background:#102a34;border:1px solid #826e47">Back</button></div>';
 let cancelled=false;overlay.querySelector('button').onclick=()=>{cancelled=true;overlay.remove();onExit?.();};parent.append(overlay);
 return {stage(label,completed){if(cancelled)throw new DOMException('Voyage loading cancelled','AbortError');overlay.querySelector('[data-stage]').textContent=label;overlay.querySelector('progress').value=completed;},dispose(){overlay.remove();}};
}
