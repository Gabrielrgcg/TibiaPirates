import {CONTROL_CUES} from './audio-catalog.mjs';
import {getAudioEngine} from './audio-engine.mjs';

const bound=Symbol.for('tibiacamp.audio.controls');
const controlSerial=Symbol.for('tibiacamp.audio.controls.serial');
/** One delegated controller handles dynamically rebuilt menus without stacking listeners. */
export function bindAudioControls(root,engine=getAudioEngine(),{allow=()=>true}={}){
 if(root[bound])return ()=>{};
 const owner='controls-'+(globalThis[controlSerial]=(globalThis[controlSerial]??0)+1);
 root[bound]=true;root.setAttribute('data-pirates-audio-controls',owner);const removers=[],play=id=>{if(allow())void engine.play(id,{owner});};
 const on=(event,fn,capture=false)=>{root.addEventListener(event,fn,capture);removers.push(()=>root.removeEventListener(event,fn,capture));};
 const control=target=>target?.closest?.('button,a[href],[role=button],[role=tab],input,select,summary');
 const enabled=el=>el&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&!el.closest('[inert]');
 const handled=el=>el?.closest('[data-m-sfx],[data-m-sfx-hover]')||el?.closest('[data-pirates-audio-controls]')!==root;
 on('pointerover',event=>{const el=control(event.target);if(event.pointerType!=='touch'&&enabled(el)&&!handled(el)&&!el.contains(event.relatedTarget))play('ui.hover');});
 on('focusin',event=>{const el=control(event.target);if(enabled(el)&&!handled(el)&&el.matches(':focus-visible'))play('ui.focus');});
 on('click',event=>{
  const el=control(event.target);if(!enabled(el)||handled(el)||el.matches('input,select'))return;
  const action=el.dataset.audio??el.dataset.action??el.getAttribute('data-tab')??el.getAttribute('aria-label')??el.textContent.trim().toLowerCase();
  const semantic=Object.keys(CONTROL_CUES).find(key=>new RegExp('\\b'+key+'\\b').test(action));
  play(el.dataset.audioCue??(el.getAttribute('role')==='tab'||el.hasAttribute('data-tab')?'ui.tab':CONTROL_CUES[semantic]??'ui.click'));
 },true);
 on('input',event=>{if(enabled(event.target)&&!handled(event.target)&&event.target.type==='range')play('ui.slider');});
 on('change',event=>{if(enabled(event.target)&&!handled(event.target)&&event.target.matches('select,input[type=checkbox],input[type=radio]'))play('ui.toggle');});
 const observer=new MutationObserver(records=>{if(!allow()){engine.stopOwner(owner);return;}for(const record of records)if(record.attributeName==='open'&&record.target.tagName==='DIALOG'&&!handled(record.target))play(record.target.open?'ui.open':'ui.close');});
 observer.observe(root,{attributes:true,subtree:true,attributeFilter:['open']});
 const dispose=()=>{removers.forEach(fn=>fn());observer.disconnect();engine.stopOwner(owner);root.removeAttribute('data-pirates-audio-controls');delete root[bound];};
 dispose.stop=()=>engine.stopOwner(owner);return dispose;
}
export const escapeAudioMenuOpen=root=>!!root.querySelector('[data-audio-escape-menu][open]');

export function mountAudioSettings(root,engine=getAudioEngine(),{release=()=>{}}={}){
 const dialog=document.createElement('dialog');dialog.className='pirates-audio-settings';dialog.setAttribute('aria-label','Audio settings');
 dialog.innerHTML=`<form method="dialog"><h2>Sound at sea</h2><p>Headphones place events around your pirate. Distance stays tied to your character.</p>${[['volume','Master'],['effects','Effects'],['creatures','Creatures'],['ambience','Ambience'],['ui','UI / Stingers']].map(([key,label])=>`<label>${label}<input aria-label="${label}" name="${key}" type="range" min="0" max="1" step="0.01"><output data-level="${key}"></output></label>`).join('')}<label><input name="muted" type="checkbox"> Mute all sounds</label><label>Output<select name="output"><option value="headphones">Headphones · 3D</option><option value="stereo">Stereo speakers</option><option value="mono">Mono</option></select></label><label>Dynamic range<select name="range"><option value="normal">Normal</option><option value="reduced">Reduced · quieter peaks</option></select></label><button type="button" data-test>Test cannon</button><p class="audio-hint">Long hearing range, controlled close volume.</p><button value="close">Back</button></form>`;
 const style=document.createElement('style');style.textContent='.pirates-audio-settings{color:#efe4c9;background:#102b34;border:1px solid #987f50;border-radius:10px;width:min(420px,calc(100vw - 60px));max-height:85vh;overflow:auto;padding:24px}.pirates-audio-settings::backdrop{background:#041019c9}.pirates-audio-settings h2{font:26px Georgia;margin:0}.pirates-audio-settings p{font:13px/1.5 system-ui;color:#afc7cb}.pirates-audio-settings form{display:grid;gap:15px}.pirates-audio-settings label{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.pirates-audio-settings input[type=range]{flex:1;min-width:100px}.pirates-audio-settings button,.pirates-audio-settings select{padding:10px;background:#244650;color:#f0deb7;border:1px solid #8e784e;border-radius:4px}.pirates-audio-settings :focus-visible{outline:2px solid #edbf69;outline-offset:3px}';
 style.textContent+='.pirates-audio-settings form{font:13px/1.5 system-ui;gap:15px}.pirates-audio-settings form label{display:flex;justify-content:flex-start;margin:0;padding:0;gap:12px;min-height:0;font:13px/1.5 system-ui}.pirates-audio-settings form input[type=range]{width:auto;flex:1;height:18px;min-height:0;margin:0;padding:0;border:0;box-shadow:none;background:transparent;accent-color:#dfb56b}.pirates-audio-settings form input[type=checkbox]{width:auto;margin:0;padding:0;box-shadow:none}.pirates-audio-settings form output{margin-left:auto;font:12px system-ui}.pirates-audio-settings form p{margin:0}';
 root.append(style,dialog);
 const reflect=()=>{for(const [key,value]of Object.entries(engine.settings)){const input=dialog.querySelector(`[name="${key}"]`);if(!input)continue;if(input.type==='checkbox')input.checked=value;else input.value=value;const output=dialog.querySelector(`[data-level="${key}"]`);if(output)output.textContent=Math.round(value*100)+'%';}};
 const off=engine.onSettings(reflect);reflect();
 const input=event=>{const el=event.target;if(!el.name)return;engine.configure({[el.name]:el.type==='checkbox'?el.checked:el.type==='range'?Number(el.value):el.value});};
 dialog.addEventListener('input',input);
 dialog.querySelector('[data-test]').onclick=async()=>{await engine.unlock();void engine.play('weapon.cannon',{owner:'settings',position:{...engine.listener,x:engine.listener.x+6}});};
 return {show({escape=false}={}){release();reflect();dialog.toggleAttribute('data-audio-escape-menu',escape);if(!dialog.open)dialog.showModal();},dispose(){off();engine.stopOwner('settings');dialog.removeEventListener('input',input);dialog.remove();style.remove();}};
}
