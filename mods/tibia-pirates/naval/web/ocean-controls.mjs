import { SEA_STATES, oceanStateLabel, sampleOceanEffects } from '../src/ocean-effects.mjs';

export function mountOceanControls(game, element) {
  const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = new URL('./ocean-controls.css', import.meta.url); document.head.append(style);
  const panel = document.createElement('details'); panel.className = 'sw-ocean-tools'; panel.open = true;
  panel.innerHTML = `<summary>OCEAN TEST SCENARIOS</summary><div class="sw-ocean-tools-body">
    <p>Real ships and crew · local sandbox</p>
    <form>
      <label>Sea condition<select name="seaState" aria-label="Test sea condition"><option value="auto">Changing weather</option>${Object.entries(SEA_STATES).map(([id, state]) => `<option value="${id}">${state.label}</option>`).join('')}</select></label>
      <label>Ocean effect<select name="effect" aria-label="Test ocean effect"><option value="waves">Waves only</option><option value="vortex">Vortex only</option><option value="both">Waves and vortex</option></select></label>
      <label>Ship class<select name="classId" aria-label="Test ship class"><option value="wooden-boat">Wooden Boat</option><option value="caravel">Caravel</option><option value="galleon">Galleon</option></select></label>
      <button type="submit">APPLY SCENARIO</button>
      <div class="sw-ocean-tool-actions"><button type="button" data-transition>Test transition</button><button type="button" data-reset>Reset ship</button></div>
    </form>
    <output data-telemetry></output><div data-status role="status">Choose a condition and hull, then apply.</div>
    <p class="sw-ocean-tip">WASD walks your character. Click the wheel to steer. Sails start folded; walk to a mast to open them. Waves change height only. Opposing AI is idle.</p>
  </div>`;
  element.append(panel);
  element.classList.add('sw-ocean-sandbox');
  panel.addEventListener('keydown', event => {
    if (event.target.closest('form') || [' ', 'Enter'].includes(event.key)) event.stopPropagation();
  });
  const form = panel.querySelector('form'), status = panel.querySelector('[data-status]');
  let scenario = { ...game.session.oceanScenario }, busy = false;
  for (const key of ['seaState', 'effect', 'classId']) form.elements.namedItem(key).value = scenario[key];
  const updateSelection = () => { form.elements.namedItem('seaState').disabled = form.elements.namedItem('effect').value === 'vortex'; };
  form.elements.namedItem('effect').addEventListener('change', updateSelection); updateSelection();
  const scenarioLabel = state => scenario.effect === 'vortex' ? 'Vortex' : `${oceanStateLabel(state.oceanEffects)}${scenario.effect === 'both' ? ' + vortex' : ''}`;
  const frameScenario = () => {
    game.renderer.unit = scenario.effect === 'waves' ? 26 : 16;
    game.renderer.focusVortex = scenario.effect !== 'waves';
  };
  frameScenario();
  async function apply(settings) {
    if (busy) return;
    busy = true; status.textContent = 'Preparing your ship…';
    for (const button of panel.querySelectorAll('button')) button.disabled = true;
    try {
      const result = await game.transport.request('ocean-scenario', settings);
      scenario = result.scenario; game.resetView(result.state);
      frameScenario();
      for (const key of ['seaState', 'effect', 'classId']) form.elements.namedItem(key).value = scenario[key];
      updateSelection();
      status.textContent = `${scenarioLabel(result.state)} · ${scenario.classId === 'wooden-boat' ? 'Wooden Boat' : scenario.classId === 'galleon' ? 'Galleon' : 'Caravel'} ready. Collapse this panel to sail.`;
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; for (const button of panel.querySelectorAll('button')) button.disabled = false; }
  }
  const selection = () => ({ seaState: form.elements.namedItem('seaState').value, effect: form.elements.namedItem('effect').value, classId: form.elements.namedItem('classId').value, time: 0 });
  form.addEventListener('submit', event => { event.preventDefault(); apply(selection()); });
  panel.querySelector('[data-reset]').addEventListener('click', () => apply(scenario));
  panel.querySelector('[data-transition]').addEventListener('click', () => {
    const settings = selection(); apply({ ...settings, seaState: 'auto', effect: settings.effect === 'vortex' ? 'both' : settings.effect, time: 82 });
  });
  const telemetry = setInterval(() => {
    const ship = game.state.ships.find(value => value.team === game.session.team);
    const height = sampleOceanEffects(ship, game.state.time, game.state.oceanEffects).height;
    panel.querySelector('[data-telemetry]').textContent = `${scenarioLabel(game.state)} · Hull height ${height.toFixed(2)} m · ${(Math.hypot(ship.vx, ship.vy) * 1.94384).toFixed(1)} kn`;
  }, 100);
  const dispose = () => { clearInterval(telemetry); style.remove(); panel.remove(); element.classList.remove('sw-ocean-sandbox'); };
  addEventListener('pagehide', dispose, { once: true });
  return { dispose };
}
