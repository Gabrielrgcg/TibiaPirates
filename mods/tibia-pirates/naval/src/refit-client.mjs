import { worldToLocal, shipObjects } from './simulation.mjs';
import { validateFitting } from './ship-hardware.mjs';

/** Fitting placement UI. The server owns the draft and commits a wheel/rudder pair together. */
export function createRefitClient({ root, renderer, transport, getActor, getShip, toast }) {
  const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = new URL('../web/hardware.css', import.meta.url).href; document.head.append(style);
  const opener = document.createElement('button'); opener.className = 'sw-refit-open'; opener.innerHTML = 'SHIP FITTINGS <kbd>B</kbd>'; opener.setAttribute('aria-label', 'Open ship fittings'); root.append(opener);
  const panel = document.createElement('section'); panel.className = 'sw-refit-panel'; panel.setAttribute('aria-label', 'Ship fittings placement'); panel.hidden = true;
  panel.innerHTML = `<div class="sw-eyebrow">SHIP FITTINGS</div><h2 data-refit-title>Refit your ship</h2><p data-refit-description></p>
    <div class="sw-pair-steps" hidden><span data-step="wheel">1 · WHEEL</span><i>→</i><span data-step="rudder">2 · PAIRED RUDDER</span></div>
    <div class="sw-fitting-catalog"><button data-fitting="wheel">Place wheel + rudder<small>A linked steering pair</small></button><button data-fitting="anchor-rope">Place rope anchor<small>Elastic rope · 700 breaking force</small></button><button data-fitting="anchor-chain">Place chain anchor<small>Heavy chain · 1,800 breaking force</small></button></div>
    <div class="sw-fitting-placement" hidden><canvas width="160" height="130" aria-label="Selected fitting model"></canvas><div class="sw-fit-fields"><label>X<input aria-label="Placement X" type="number" step="0.05"></label><label>Y<input aria-label="Placement Y" type="number" step="0.05"></label><label>Rotation<input aria-label="Fitting rotation" type="number" step="15" min="0" max="359"></label></div><div class="sw-anchor-edges" hidden><button data-edge="port">Port edge</button><button data-edge="starboard">Starboard edge</button></div><p class="sw-fit-hint">Click on the canvas to place. Move the pointer for a preview.<br>T rotates · Enter places at the coordinates above.</p><button class="sw-fit-place"></button><p data-fit-validity role="status"></p></div>
    <button class="sw-fit-done">FINISH REFIT</button><button class="sw-fit-cancel">Cancel / leave fitting placement</button><small class="sw-fit-note">Your ship slows down while refitting. Completed fittings stay installed; an unfinished steering pair is discarded.</small>`;
  root.append(panel);
  const q = selector => panel.querySelector(selector), listeners = [];
  const on = (target, event, callback) => { target.addEventListener(event, callback); listeners.push(() => target.removeEventListener(event, callback)); };
  const drafts=new Map();let suspended=false;
  let stage = null, pending = false, preview = null, disposed = false;
  const active = () => getShip()?.refit?.owner === getActor()?.id;
  const values = () => ({ x: Number(q('[aria-label="Placement X"]').value), y: Number(q('[aria-label="Placement Y"]').value), rotation: Number(q('[aria-label="Fitting rotation"]').value) });
  function setValues(value) {
    for (const [key, label] of [['x', 'Placement X'], ['y', 'Placement Y'], ['rotation', 'Fitting rotation']]) q(`[aria-label="${label}"]`).value = String(Math.round((value[key] ?? 0) * 100) / 100);
  }
  async function request(command) {
    if (pending || disposed) return; pending = true;
    try {
      if (!transport.fittings) throw Error('This host transport does not provide ship refitting.');
      const previous = stage, result = await transport.fittings(command);
      if(command.action==='finish'||command.action==='cancel')drafts.clear();
      if (command.action === 'place' && previous === 'rudder' && result.refit?.stage === 'catalog') toast('Wheel and rudder installed as a pair.');
      if (command.action === 'place' && previous === 'wheel') toast('Wheel placed. Now place its paired rudder at the stern.');
    } catch (error) { toast(error.message); } finally { pending = false; }
  }
  function updatePreview() {
    if (!active() || !stage || stage === 'catalog') { renderer.refitPreview = null; return; }
    preview = { stage, ...values() }; renderer.refitPreview = preview;
    const ship = getShip(), checked = validateFitting(ship, stage, preview, shipObjects(ship)), moving = Math.hypot(ship.vx, ship.vy) > .35;
    q('[data-fit-validity]').textContent = moving ? 'Braking for refit…' : checked.ok ? stage === 'rudder' ? 'Valid stern mount. Place to complete the steering pair.' : 'Valid fitting position.' : checked.error;
    q('.sw-fit-place').disabled = moving || !checked.ok || pending;
    const target = q('.sw-fitting-placement canvas'), ctx = target.getContext('2d'); ctx.clearRect(0, 0, target.width, target.height);
    ctx.fillStyle = '#12333e'; ctx.fillRect(0, 0, target.width, target.height);
    renderer.painter.draw(ctx, stage === 'wheel' ? 'boat-steering-wheel' : stage, preview.rotation, 80, 88, 1.35, 1, 'catalog-preview');
  }
  function update() {
    if(suspended&&active()){panel.hidden=true;root.classList.remove('sw-refitting');renderer.refitting=false;return;}
    const showing = active(), refit = getShip()?.refit; panel.hidden = !showing || suspended;
    opener.hidden = Boolean(getShip()?.layout);
    opener.disabled = getActor()?.dead || getShip()?.phase !== 'sailing';
    root.classList.toggle('sw-refitting', showing); renderer.refitting = showing; opener.hidden = showing || Boolean(getShip()?.layout);
    if (!showing) { stage = null; suspended=false;renderer.refitPreview = null; return; }
    const changedStage = stage !== refit.stage;
    if (changedStage) {
      stage = refit.stage;
      const defaultPoint = stage === 'wheel' ? getShip().fittings.wheel : stage === 'rudder' ? getShip().fittings.rudder : stage === 'anchor-chain' ? getShip().fittings.anchors[1] : getShip().fittings.anchors[0];
      setValues(drafts.get(stage) ?? defaultPoint ?? { x: -6.55, y: 0, rotation: 0 });
    }
    const catalog = stage === 'catalog', pair = stage === 'wheel' || stage === 'rudder';
    q('[data-refit-title]').textContent = catalog ? 'Refit your ship' : stage === 'wheel' ? 'Place steering wheel' : stage === 'rudder' ? 'Place paired rudder' : stage === 'anchor-chain' ? 'Place chain anchor' : 'Place rope anchor';
    q('[data-refit-description]').textContent = catalog ? 'Choose a fitting, then place its 3D model on your ship.' : stage === 'wheel' ? 'Choose a spot on the raised quarterdeck. Rudder placement opens automatically next.' : stage === 'rudder' ? 'Mount the matching rudder just outside the stern. The pair becomes active together.' : 'Mount on a clear outer deck edge, facing out over the sea.';
    q('.sw-fitting-catalog').hidden = !catalog; q('.sw-fitting-placement').hidden = catalog; q('.sw-pair-steps').hidden = !pair;
    q('[data-step="wheel"]').classList.toggle('is-active', stage === 'wheel'); q('[data-step="rudder"]').classList.toggle('is-active', stage === 'rudder');
    q('.sw-anchor-edges').hidden = !stage.startsWith('anchor'); q('.sw-fit-done').disabled = stage === 'rudder';
    q('.sw-fit-place').textContent = stage === 'wheel' ? 'PLACE WHEEL → RUDDER' : stage === 'rudder' ? 'PLACE RUDDER · COMPLETE PAIR' : 'INSTALL ANCHOR';
    updatePreview();
    if (changedStage) {
      const title = q('[data-refit-title]'); title.tabIndex = -1; title.focus({ preventScroll: true }); panel.scrollTop = 0;
    }
  }
  on(opener, 'click', () => request({ action: 'begin' }));
  for (const button of panel.querySelectorAll('[data-fitting]')) on(button, 'click', () => request({ action: 'select', kind: button.dataset.fitting }));
  for (const input of panel.querySelectorAll('input')) on(input, 'input', updatePreview);
  for (const button of panel.querySelectorAll('[data-edge]')) on(button, 'click', () => { setValues({ x: -4.5, y: button.dataset.edge === 'port' ? -2.1 : 2.1, rotation: button.dataset.edge === 'port' ? 0 : 180 }); updatePreview(); });
  on(q('.sw-fit-place'), 'click', () => request({ action: 'place', ...values() }));
  on(q('.sw-fit-done'), 'click', () => request({ action: 'finish' })); on(q('.sw-fit-cancel'), 'click', () => request({ action: 'cancel' }));
  return {
    get active() { return active()&&!suspended; }, update,
    suspend(){if(stage)drafts.set(stage,values());suspended=true;panel.hidden=true;renderer.refitting=false;renderer.refitPreview=null;},
    toggle() { suspended=false;request({ action: active() ? 'cancel' : 'begin' }); },
    key(key) { if (key === 'escape') request({ action: 'cancel' }); if (key === 'enter') request({ action: 'place', ...values() }); if (key === 't') { const next = values(); next.rotation = (next.rotation + 15) % 360; setValues(next); updatePreview(); } },
    pointer(x, y) {
      if (!active() || !stage || stage === 'catalog') return;
      const z = stage === 'wheel' ? 1.95 : stage === 'rudder' ? .25 : .85, w = renderer.unproject(x, y), local = worldToLocal(getShip(), { x: w.x + z * .5, y: w.y - z * .5 });
      setValues({ ...local, rotation: values().rotation }); updatePreview();
    },
    placeAt(x, y) { if (active() && stage !== 'catalog') { this.pointer(x, y); request({ action: 'place', ...values() }); } },
    dispose() { disposed = true; listeners.forEach(remove => remove()); style.remove(); opener.remove(); panel.remove(); renderer.refitting = false; renderer.refitPreview = null; },
  };
}
