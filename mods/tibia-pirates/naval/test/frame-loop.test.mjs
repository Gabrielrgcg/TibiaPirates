import test from 'node:test';
import assert from 'node:assert/strict';
import { startFrameLoop } from '../src/frame-loop.mjs';

test('render time follows actual callback gaps so camera response does not slow with P45 frame rate',()=>{
 let time=0,animate;const deltas=[];
 const stop=startFrameLoop((at,dt)=>deltas.push([at,dt]),{maxFps:30,now:()=>time,visible:()=>true,requestFrame:fn=>{animate=fn;return 1;},cancelFrame(){},setTimer:()=>1,clearTimer(){}});
 time=16;animate();time=96;animate();time=5096;animate();stop();
 assert.equal(deltas[0][1],1/30);assert.equal(deltas[1][1],.08);assert.equal(deltas[2][1],.1,'resuming from a long pause remains bounded');
});

function clock(options={},render=()=>{}) {
  let time = 0, serial = 0, showing = true;
  const animations = new Map(), timers = new Map(), draws = [];
  const stop = startFrameLoop(now => {draws.push(now);render(now);}, {
    now: () => time, visible: () => showing,
    requestFrame: callback => { const id = ++serial; animations.set(id, callback); return id; },
    cancelFrame: id => animations.delete(id),
    setTimer: (callback, ms) => { const id = ++serial; timers.set(id, { callback, at: time + ms }); return id; },
    clearTimer: id => timers.delete(id),
    ...options,
  });
  return { draws, animations, timers, stop,
    visibility(value) { showing = value; },
    advance(until, animate = false) {
      for (; time < until;) {
        time = Math.min(until, time + 1);
        for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.callback(); }
        if (animate && time % 16 === 0) {
          const pending = [...animations]; animations.clear(); for (const [, callback] of pending) callback(time);
        }
      }
    },
  };
}

test('frame errors stay observable without killing either animation schedule',()=>{
  let failing=true;const error=Error('transient combat frame');
  const browser=clock({},()=>{if(failing)throw error;});
  assert.throws(()=>browser.advance(16,true),e=>e===error);
  assert.equal(browser.timers.size,1,'watchdog reschedules even when rendering throws');
  // The next animation callback hits the same invalid snapshot too.
  assert.throws(()=>browser.advance(32,true),e=>e===error);
  assert.equal(browser.animations.size,1,'rAF reschedules even when rendering throws');
  failing=false;browser.advance(150,true);
  assert.ok(browser.draws.at(-1)>=140,'a subsequent valid snapshot resumes rendering');
  browser.stop();assert.equal(browser.animations.size,0);assert.equal(browser.timers.size,0);
});

test('the arcade 30fps budget limits both normal animation and held-key fallback work',()=>{
  for(const animate of [false,true]){
    const browser=clock({maxFps:30});browser.advance(1000,animate);
    assert.ok(browser.draws.length>=27&&browser.draws.length<=31,`${browser.draws.length} frames`);
    assert.ok(browser.draws.slice(1).every((time,n)=>time-browser.draws[n]>=32));browser.stop();
  }
});

test('held-key animation starvation does not freeze rendering until key release', () => {
  const browser = clock(); browser.advance(1000);
  assert.ok(browser.draws.length >= 50);
  assert.ok(Math.max(...browser.draws.slice(1).map((time, n) => time - browser.draws[n])) <= 19);
  assert.equal(browser.animations.size, 1, 'fallback must not accumulate animation requests');
  browser.stop();
});

test('normal animation frames remain smooth and delayed callbacks do not draw twice', () => {
  const browser = clock(); browser.advance(1000, true);
  assert.ok(browser.draws.length >= 60 && browser.draws.length <= 63);
  assert.ok(browser.draws.slice(1).every((time, n) => time - browser.draws[n] >= 8));
  browser.stop();
});

test('hidden tabs do no fallback drawing and leaving cancels both schedules', () => {
  const browser = clock(); browser.visibility(false); browser.advance(1000, true);
  assert.equal(browser.draws.length, 0);
  browser.visibility(true); browser.advance(1100);
  assert.ok(browser.draws.length > 0);
  browser.stop(); assert.equal(browser.animations.size, 0); assert.equal(browser.timers.size, 0);
  const count = browser.draws.length; browser.advance(2000, true); assert.equal(browser.draws.length, count);
});

test('a 14ms renderer keeps every healthy 60Hz animation callback',()=>{
  let time=0,animation,draws=0;
  const stop=startFrameLoop(()=>{draws++;time+=14;},{
    now:()=>time,visible:()=>true,requestFrame:callback=>{animation=callback;return 1;},cancelFrame(){},
    setTimer:()=>1,clearTimer(){},
  });
  for(let frame=1;frame<=60;frame++){time=frame*1000/60;animation(time);}
  stop();assert.equal(draws,60,'finishing close to the next vsync must not discard that vsync');
});
