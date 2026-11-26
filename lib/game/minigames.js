// 미니게임 미션: 문제 생성 / 채점 / 봇 결과 (서버·클라이언트 공용)
// 같은 seed로 서버와 클라이언트가 똑같은 문제를 만들고, 채점은 서버가 합니다.

export const MINIGAMES = {
  mash: { name: '통장 지키기', emoji: '🐷', how: '5초 동안 돼지저금통을 미친 듯이 연타! 많이 누를수록 안 털림', seconds: 5 },
  ramen: { name: '라면 물 맞추기', emoji: '🍜', how: '물이 차오르다가 선에 딱 맞을 때 STOP! 넘치면 맛없음', seconds: 6 },
  memory: { name: '엄마 심부름', emoji: '🛒', how: '엄마가 부른 물건 4개를 외웠다가 골라오기. 틀리면 등짝 스매싱', seconds: 10 },
  reaction: { name: '화장실 눈치게임', emoji: '🚽', how: '불이 초록색으로 바뀌는 순간 탭! 너무 빨리 누르면 민망해짐', seconds: 6 },
  math: { name: '더치페이 계산', emoji: '🍗', how: '1인당 얼마? 빨리 맞힐수록 좋음. 친구들이 계산기 기다리는 중', seconds: 8 },
};
export const MINIGAME_IDS = Object.keys(MINIGAMES);

export const GRADES = {
  S: { label: 'S', title: '인간 승리', reward: 250 },
  A: { label: 'A', title: '꽤 함', reward: 150 },
  B: { label: 'B', title: '애매함', reward: 60 },
  F: { label: 'F', title: '킹받네', reward: -80 },
};

// 시드 난수
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ITEMS = ['🥚 계란', '🧅 양파', '🍜 라면', '🧻 휴지', '🥛 우유', '🍌 바나나', '🧂 소금', '🍫 초콜릿', '🐟 고등어', '🧄 마늘'];
const FOODS = [['치킨', '마리', [18, 20, 22, 24]], ['마라탕', '그릇', [12, 14, 16, 18]], ['피자', '판', [20, 24, 26, 28]], ['떡볶이', '인분', [6, 8, 10, 12]]];

/** 문제 데이터 (클라이언트 표시용, 정답 포함 — 정답 검증은 서버가 다시 계산) */
export function puzzle(game, seed) {
  const r = rng(seed);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  switch (game) {
    case 'ramen':
      return { target: 0.35 + r() * 0.4, speed: 0.38 + r() * 0.2 };
    case 'reaction':
      return { wait: 1500 + Math.floor(r() * 2200) };
    case 'memory': {
      const idx = ITEMS.map((_, i) => i).sort(() => r() - 0.5);
      const shown = idx.slice(0, 4);
      const options = [...idx.slice(0, 8)].sort(() => r() - 0.5);
      return { items: ITEMS, shown, options };
    }
    case 'math': {
      const [food, unit, prices] = pick(FOODS);
      const price = pick(prices);
      const count = 1 + Math.floor(r() * 4);
      const total = price * count;
      const divisors = [2, 3, 4, 5, 6].filter((n) => total % n === 0);
      const people = divisors.length ? pick(divisors) : 2;
      const answer = total / people;
      const set = new Set([answer]);
      for (const d of [1, -1, 2, -2, 3, 5, -3]) { if (set.size >= 4) break; if (answer + d > 0) set.add(answer + d); }
      const choices = [...set].sort(() => r() - 0.5);
      return { question: `${food} ${count}${unit} (한 ${unit}에 ${price}천원)을 ${people}명이 더치페이하면 1인당?`, choices, answer, unit: '천원' };
    }
    default:
      return {};
  }
}

/** 채점: 클라이언트가 보낸 결과 → 등급 */
export function grade(game, seed, result = {}) {
  const pz = puzzle(game, seed);
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
  switch (game) {
    case 'mash': {
      const taps = num(result.taps, 0, 80) ?? 0; // 5초에 80번 이상은 인간이 아님
      return taps >= 40 ? 'S' : taps >= 30 ? 'A' : taps >= 18 ? 'B' : 'F';
    }
    case 'ramen': {
      const pos = num(result.pos, 0, 1.2);
      if (pos == null) return 'F';
      const err = Math.abs(pos - pz.target);
      return err < 0.03 ? 'S' : err < 0.07 ? 'A' : err < 0.14 ? 'B' : 'F';
    }
    case 'reaction': {
      if (result.early) return 'F';
      const ms = num(result.ms, 0, 5000);
      if (ms == null || ms < 90) return 'F'; // 90ms 미만은 예측 탭(=반칙)
      return ms < 330 ? 'S' : ms < 470 ? 'A' : ms < 750 ? 'B' : 'F';
    }
    case 'memory': {
      const picks = Array.isArray(result.picks) ? [...new Set(result.picks.map(Number))].slice(0, 4) : [];
      const right = picks.filter((i) => pz.shown.includes(i)).length;
      return right === 4 ? 'S' : right === 3 ? 'A' : right === 2 ? 'B' : 'F';
    }
    case 'math': {
      if (Number(result.choice) !== pz.answer) return 'F';
      const ms = num(result.ms, 0, 60000) ?? 60000;
      return ms < 3500 ? 'S' : 'A';
    }
  }
  return 'F';
}

/** 같은 등급끼리 순위를 가르는 점수 (클수록 좋음) */
export function scoreValue(game, seed, result = {}) {
  const pz = puzzle(game, seed);
  const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  switch (game) {
    case 'mash': return Math.min(80, n(result.taps, 0));
    case 'ramen': return -Math.abs(n(result.pos, 9) - pz.target);
    case 'reaction': return result.early ? -1e6 : -Math.max(90, n(result.ms, 1e5));
    case 'memory': return (Array.isArray(result.picks) ? result.picks.filter((i) => pz.shown.includes(Number(i))).length : 0);
    case 'math': return Number(result.choice) === pz.answer ? -n(result.ms, 6e4) : -1e6;
  }
  return 0;
}

/** 봇 결과 (적당히 잘함) */
export function botResult(game, seed, rand = Math.random) {
  const pz = puzzle(game, seed);
  switch (game) {
    case 'mash': return { taps: 15 + Math.floor(rand() * 30) };
    case 'ramen': return { pos: pz.target + (rand() - 0.5) * 0.25 };
    case 'reaction': return rand() < 0.12 ? { early: true } : { ms: 250 + Math.floor(rand() * 500) };
    case 'memory': {
      const good = pz.shown.slice(0, 2 + Math.floor(rand() * 3));
      const bad = pz.options.filter((i) => !pz.shown.includes(i)).slice(0, 4 - good.length);
      return { picks: [...good, ...bad] };
    }
    case 'math': return rand() < 0.7 ? { choice: pz.answer, ms: 2000 + rand() * 4000 } : { choice: pz.choices.find((c) => c !== pz.answer), ms: 3000 };
  }
  return {};
}
