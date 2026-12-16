/** Fixed physics steps driven by elapsed time, so late timers do not slow the match. */
export class SimulationClock {
  constructor(rate, now = 0) { this.stepMs = 1000 / rate; this.reset(now); }
  reset(now) { this.last = now; this.remainder = 0; }
  advance(now, active = true) {
    const elapsed = Math.max(0, now - this.last); this.last = now;
    if (!active) { this.remainder = 0; return 0; }
    // Retain ordinary combat stalls as debt, yielding between bounded batches.
    // A process suspended for over a second still starts with a short catch-up.
    this.remainder += elapsed>1000?250:elapsed;
    const steps = Math.min(Math.ceil(250/this.stepMs),Math.floor((this.remainder + 1e-7) / this.stepMs));
    this.remainder = Math.max(0, this.remainder - steps * this.stepMs);
    return steps;
  }
  get delay() { return Math.max(1, this.stepMs - this.remainder); }
  delayAt(now) { return Math.max(1,this.stepMs-this.remainder-Math.max(0,now-this.last)); }
}
