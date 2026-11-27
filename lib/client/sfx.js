let actx = null;
let muted = false;
export const setMuted = (m) => { muted = m; };

function ac() {
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  return actx;
}
// 짧은 잡음 (주사위 달그락, 동전 쨍그랑)
function noise(dur, freq, vol, type = 'bandpass') {
  if (muted || typeof window === 'undefined') return;
  try {
    const a = ac();
    const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = type; f.frequency.value = freq; g.gain.value = vol;
    src.connect(f).connect(g).connect(a.destination);
    src.start();
  } catch { /* 오디오 불가 */ }
}
// 음높이가 미끄러지는 소리 (뿅, 띠용)
function slide(f0, f1, dur, type = 'square', vol = 0.06) {
  if (muted || typeof window === 'undefined') return;
  try {
    const a = ac(), o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  } catch { /* 오디오 불가 */ }
}
let stepN = 0;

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
  // 주사위: 달그락달그락 → 탁!
  dice: () => { stepN = 0; for (let k = 0; k < 7; k++) setTimeout(() => noise(0.05, 1500 + Math.random() * 2500, 0.5), k * 75 + Math.random() * 30); setTimeout(() => { noise(0.08, 600, 0.7, 'lowpass'); beep(180, 0.06, 'square', 0.05); }, 620); },
  // 이동: 한 칸씩 갈수록 음이 올라가는 통통 소리
  step: () => { const f = 420 * 2 ** (Math.min(stepN++, 14) / 12); slide(f, f * 1.5, 0.08, 'triangle', 0.07); },
  coin: () => { beep(988, 0.08, 'square', 0.04); setTimeout(() => beep(1319, 0.15, 'square', 0.04), 80); setTimeout(() => noise(0.05, 6000, 0.15, 'highpass'), 60); },
  pay: () => { beep(330, 0.12, 'sawtooth', 0.04); setTimeout(() => beep(220, 0.18, 'sawtooth', 0.04), 100); },
  // 건설: 뿅뿅뿅 쌓이는 소리
  build: () => [0, 1, 2].forEach((k) => setTimeout(() => slide(300 + k * 180, 600 + k * 260, 0.09, 'square', 0.05), k * 80)),
  // 잭팟: 동전 와르르
  jackpot: () => { for (let k = 0; k < 14; k++) setTimeout(() => { beep(1200 + Math.random() * 900, 0.07, 'square', 0.035); noise(0.04, 7000, 0.12, 'highpass'); }, k * 60); },
  // 랜드마크: 웅장(?)한 빰빠밤
  landmark: () => [[392, 0], [392, 120], [392, 240], [523, 380], [659, 640], [784, 820]].forEach(([f, t]) => setTimeout(() => { beep(f, 0.22, 'sawtooth', 0.04); beep(f / 2, 0.22, 'triangle', 0.05); }, t)),
  // 실패: 띠요옹
  boing: () => slide(500, 120, 0.4, 'triangle', 0.08),
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, k) => setTimeout(() => beep(f, 0.18, 'triangle', 0.07), k * 130)),
  // 통행료 낼 때: 뿌우웅~
  fart: () => {
    if (muted || typeof window === 'undefined') return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const dur = 0.55, t0 = actx.currentTime;
      const o = actx.createOscillator(), g = actx.createGain(), f = actx.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(110, t0);
      o.frequency.exponentialRampToValueAtTime(55, t0 + dur);
      const lfo = actx.createOscillator(), lg = actx.createGain();
      lfo.frequency.value = 28; lg.gain.value = 25;
      lfo.connect(lg).connect(o.frequency);
      f.type = 'lowpass'; f.frequency.value = 600;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(f).connect(g).connect(actx.destination);
      o.start(t0); lfo.start(t0); o.stop(t0 + dur); lfo.stop(t0 + dur);
    } catch { /* 오디오 불가 */ }
  },
  turn: () => { beep(880, 0.08); setTimeout(() => beep(1175, 0.12), 90); },
};
