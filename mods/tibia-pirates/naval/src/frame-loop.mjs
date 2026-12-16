/** Some embedded browsers defer animation callbacks during held keyboard input.
 * Keep one animation request, with a visible-page timer as a fallback. */
export function startFrameLoop(frame, {
  requestFrame = callback => requestAnimationFrame(callback),
  cancelFrame = id => cancelAnimationFrame(id),
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = id => clearTimeout(id),
  now = () => performance.now(),
  visible = () => document.visibilityState !== 'hidden',
  maxFps = 60,
} = {}) {
  if(!Number.isFinite(maxFps)||maxFps<=0)throw new RangeError('Frame rate must be positive.');
  let stopped = false, animation, timer, last = -Infinity, finished = -Infinity;
  const interval = 1000 / maxFps + 2; // Give a normal animation callback a small scheduling margin.
  function draw() {
    const time = now();
    // A delayed animation callback can arrive immediately after the timer drew.
    if (time - last < (maxFps>=60?8:1000/maxFps-2)) return;
    const elapsed=Number.isFinite(last)?Math.min(.1,Math.max(0,(time-last)/1000)):1/maxFps;
    last = time;
    try { frame(time,elapsed); } finally { finished = now(); }
  }
  function watchdog() {
    if (stopped) return;
    try { if (visible() && now() - last >= interval) draw(); }
    finally { if(!stopped)timer = setTimer(watchdog, visible() ? Math.max(1, last + interval - now(), finished + 4 - now()) : 100); }
  }
  function animate() {
    if (stopped) return;
    // Keep errors observable while allowing a later valid snapshot to redraw.
    try { if (visible()) draw(); }
    finally { if(!stopped)animation = requestFrame(animate); }
  }
  animation = requestFrame(animate); timer = setTimer(watchdog, 16);
  return () => { stopped = true; cancelFrame(animation); clearTimer(timer); };
}
