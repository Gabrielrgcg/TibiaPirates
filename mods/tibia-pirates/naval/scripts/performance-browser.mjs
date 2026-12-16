/** Private browser harness using the production renderer and HTTP/SSE transport. */
export async function mountPerformanceRenderer(page, base) {
  // The battle HUD has two team slots; renderer stress does not alter that game mode.
  await page.route('**/__performance', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>html,body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0;pointer-events:none}</style><canvas></canvas>' }));
  await page.goto(base + '/__performance');
  await page.evaluate(async () => {
    const { HttpShipWarsTransport } = await import('/src/avatar-client.mjs');
    const { MarineRenderer } = await import('/src/marine-renderer.mjs');
    const { loadShipModels } = await import('/src/renderer.mjs');
    const { loadHeroAppearances } = await import('/src/hero-appearance.mjs');
    const transport = new HttpShipWarsTransport(), session = await transport.connect({ heroId: 'corsair' });
    const ships = await loadShipModels(), creatures = await (await fetch('/fishing/assets/creatures.json')).json();
    const renderer = new MarineRenderer(document.querySelector('canvas'), ships, creatures, { outfitPainter: await loadHeroAppearances() });
    await renderer.loadEquipment(); await renderer.enableCameras(message => { renderer.failureReason = message; });
    const game = window.performanceGame = { renderer, transport, state: session.state };
    const receive = state => { game.state = state; renderer.update(state, session.seatId); };
    receive(session.state); transport.subscribe(receive);
    const frame = now => { renderer.frame(now, 1 / 60); requestAnimationFrame(frame); }; requestAnimationFrame(frame);
  });
}
