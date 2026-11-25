let actx = null;
let muted = false;
export const setMuted = (m) => { muted = m; };

function beep(freq = 440, dur = 0.08, type = 'sine', vol = 0.08) {
  if (muted || typeof window === 'undefined') return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch { /* 오디오 불가 */ }
}

export const sfx = {
  dice: () => { for (let k = 0; k < 6; k++) setTimeout(() => beep(200 + Math.random() * 300, 0.04, 'square', 0.04), k * 90); },
  step: () => beep(660, 0.05, 'triangle', 0.05),
  coin: () => { beep(988, 0.08, 'square', 0.04); setTimeout(() => beep(1319, 0.15, 'square', 0.04), 80); },
  pay: () => { beep(330, 0.12, 'sawtooth', 0.04); setTimeout(() => beep(220, 0.18, 'sawtooth', 0.04), 100); },
  build: () => [523, 659, 784].forEach((f, k) => setTimeout(() => beep(f, 0.1, 'triangle', 0.06), k * 70)),
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, k) => setTimeout(() => beep(f, 0.18, 'triangle', 0.07), k * 130)),
  turn: () => { beep(880, 0.08); setTimeout(() => beep(1175, 0.12), 90); },
};
