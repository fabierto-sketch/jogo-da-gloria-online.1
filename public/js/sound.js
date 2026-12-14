/* Sons sintetizados (sem ficheiros): dado, passos, carta, bónus, penalização, vitória. */
(function () {
  'use strict';
  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem('gloria:mute') === '1'; } catch { /* */ }
  const ac = () => {
    if (muted) return null;
    try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch { return null; }
    return ctx;
  };
  function tone(f, t, type, vol, when) {
    const c = ac(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    const s = c.currentTime + (when || 0);
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, s);
    g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol || 0.08, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + t);
    o.connect(g).connect(c.destination); o.start(s); o.stop(s + t + 0.05);
  }
  function knock(when, vol) {
    const c = ac(); if (!c) return;
    const len = 0.05, buf = c.createBuffer(1, c.sampleRate * len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.frequency.value = 1400 + Math.random() * 900; g.gain.value = vol || 0.4;
    src.buffer = buf; src.connect(f).connect(g).connect(c.destination); src.start(c.currentTime + (when || 0));
  }
  window.Sound = {
    get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('gloria:mute', muted ? '1' : '0'); } catch { /* */ } return muted; },
    dice() { for (let i = 0; i < 9; i++) knock(i * 0.09 + Math.random() * 0.04, 0.5 - i * 0.04); },
    step(n) { tone(320 + (n % 6) * 30, 0.08, 'triangle', 0.05); },
    flip() { knock(0, 0.25); tone(660, 0.12, 'sine', 0.04, 0.05); },
    good() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, 'sine', 0.07, i * 0.08)); },
    bad() { tone(300, 0.25, 'sawtooth', 0.04); tone(220, 0.3, 'sawtooth', 0.04, 0.15); },
    chime() { tone(880, 0.3, 'sine', 0.05); tone(1320, 0.4, 'sine', 0.03, 0.08); },
    win() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.07, i * 0.13)); },
    msg() { tone(990, 0.08, 'sine', 0.04); }
  };
})();
