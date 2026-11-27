// 오리지널 8비트 배경음악 (Web Audio로 실시간 연주, 음원 파일 없음)
// 멜로디·베이스는 이 게임을 위해 직접 만든 루프입니다.

const NOTE = (n) => {
  if (!n || n === '-') return null;
  const m = /^([A-G])(#?)(\d)$/.exec(n);
  const idx = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0);
  const midi = 12 * (Number(m[3]) + 1) + idx;
  return 440 * 2 ** ((midi - 69) / 12);
};

// 8분음표 단위. 한 마디 = 8칸. '-' = 쉼/이어짐
const TRACKS = {
  // 로비: 느긋하고 통통 튀는 느낌
  lobby: {
    bpm: 112,
    lead: [
      'E5', '-', 'G5', 'E5', 'C5', '-', 'D5', 'E5',
      'F5', '-', 'A5', 'F5', 'D5', '-', '-', '-',
      'G5', '-', 'E5', 'G5', 'C6', '-', 'B5', 'A5',
      'G5', '-', 'E5', '-', 'D5', '-', '-', '-',
      'E5', '-', 'G5', 'E5', 'C5', '-', 'D5', 'E5',
      'F5', '-', 'A5', 'C6', 'B5', '-', 'G5', '-',
      'A5', 'G5', 'F5', 'E5', 'D5', '-', 'E5', 'D5',
      'C5', '-', '-', '-', '-', '-', '-', '-',
    ],
    bass: ['C3', 'G2', 'F2', 'C3', 'C3', 'A2', 'G2', 'G2', 'C3', 'G2', 'F2', 'G2', 'A2', 'F2', 'G2', 'C3'],
  },
  // 게임: 빠르고 킹받는 느낌
  game: {
    bpm: 138,
    lead: [
      'C5', 'C5', 'G4', 'C5', 'E5', '-', 'D5', 'C5',
      'D5', 'D5', 'A4', 'D5', 'F5', '-', 'E5', 'D5',
      'E5', 'G5', 'E5', 'C5', 'D5', 'E5', 'F5', 'D5',
      'G5', '-', 'F5', '-', 'E5', '-', 'D5', '-',
      'C5', 'C5', 'G4', 'C5', 'E5', '-', 'D5', 'C5',
      'A5', 'A5', 'F5', 'A5', 'G5', '-', 'E5', 'C5',
      'F5', 'E5', 'D5', 'C5', 'B4', 'C5', 'D5', 'B4',
      'C5', '-', 'G4', '-', 'C5', '-', '-', '-',
    ],
    bass: ['C3', 'C3', 'D3', 'D3', 'E3', 'C3', 'G2', 'G2', 'C3', 'C3', 'F2', 'F2', 'G2', 'G2', 'C3', 'G2'],
  },
};

let ctx = null, master = null, noiseBuf = null;
let enabled = false, wanted = 'lobby', playing = null;
let timer = null, step = 0, nextTime = 0;
const listeners = new Set();

function ensureCtx() {
  if (ctx) return ctx;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = 0.045;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

function tone(freq, t, dur, type, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function drum(t, kind) {
  if (kind === 'kick') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.15);
    return;
  }
  const src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  src.buffer = noiseBuf;
  f.type = kind === 'hat' ? 'highpass' : 'bandpass';
  f.frequency.value = kind === 'hat' ? 7000 : 1800;
  const v = kind === 'hat' ? 0.18 : 0.5, d = kind === 'hat' ? 0.03 : 0.1;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  src.connect(f).connect(g).connect(master);
  src.start(t); src.stop(t + d + 0.01);
}

function schedule() {
  const tr = TRACKS[playing];
  const eighth = 60 / tr.bpm / 2;
  while (nextTime < ctx.currentTime + 0.15) {
    const i = step % tr.lead.length;
    const n = NOTE(tr.lead[i]);
    if (n) {
      // 다음 칸이 '-'이면 길게
      let len = 1;
      while (len < 4 && tr.lead[(i + len) % tr.lead.length] === '-') len++;
      tone(n, nextTime, eighth * len * 0.9, 'square', 0.35);
    }
    if (i % 4 === 0) {
      const b = NOTE(tr.bass[(i / 4) % tr.bass.length]);
      tone(b, nextTime, eighth * 3.6, 'triangle', 0.7);
    }
    if (i % 4 === 0) drum(nextTime, 'kick');
    if (i % 8 === 4) drum(nextTime, 'snare');
    drum(nextTime, 'hat');
    nextTime += eighth;
    step++;
  }
}

function start() {
  if (!enabled || typeof window === 'undefined') return;
  ensureCtx();
  if (ctx.state === 'suspended') ctx.resume();
  if (playing === wanted && timer) return;
  stopLoop();
  playing = wanted;
  step = 0;
  nextTime = ctx.currentTime + 0.05;
  timer = setInterval(schedule, 40);
}

function stopLoop() {
  if (timer) clearInterval(timer);
  timer = null;
  playing = null;
}

export const bgm = {
  get enabled() { return enabled; },
  init() {
    try { enabled = localStorage.getItem('dwt-bgm') !== '0'; } catch { enabled = true; }
    // 브라우저 정책상 첫 터치/클릭 뒤에 재생 시작
    const kick = () => { start(); window.removeEventListener('pointerdown', kick); window.removeEventListener('keydown', kick); };
    window.addEventListener('pointerdown', kick);
    window.addEventListener('keydown', kick);
    listeners.forEach((fn) => fn(enabled));
  },
  play(track) {
    wanted = track;
    if (enabled && ctx && ctx.state === 'running') start();
  },
  toggle() {
    enabled = !enabled;
    try { localStorage.setItem('dwt-bgm', enabled ? '1' : '0'); } catch { /* ignore */ }
    if (enabled) start(); else stopLoop();
    listeners.forEach((fn) => fn(enabled));
    return enabled;
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
