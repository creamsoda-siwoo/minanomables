import { BOARD } from './board.js';
import { botResult } from './minigames.js';

// 간단한 AI: 봇 플레이어 / 시간 초과 / 연결이 끊긴 플레이어를 대신 플레이
export function botAction(g, p) {
  const pd = g.pending;
  const rand = Math.random;
  switch (g.phase) {
    case 'roll':
      if (p.island > 0 && p.cards.includes('escape')) return { type: 'escapeCard' };
      if (p.island > 0 && p.cash > 1200) return { type: 'escape' };
      return { type: 'roll', parity: rand() < 0.3 ? (rand() < 0.5 ? 'odd' : 'even') : null };
    case 'travel': {
      // 업그레이드 가능한 내 도시 > 비싼 빈 도시 > 출발지
      const mine = g.ownedBy(p.id).filter((i) => BOARD[i].type === 'city' && g.tiles[i].level < 5);
      if (mine.length) return { type: 'travel', tile: mine[Math.floor(rand() * mine.length)] };
      const empty = BOARD.map((b, i) => i).filter((i) => BOARD[i].type === 'city' && !g.tiles[i].owner && BOARD[i].price <= p.cash - 200);
      if (empty.length) return { type: 'travel', tile: empty.sort((a, b) => BOARD[b].price - BOARD[a].price)[0] };
      return { type: 'travel', tile: 0 };
    }
    case 'build': {
      const reserve = 250;
      const ok = pd.options.filter((o) => o.level === 5 ? o.cost <= p.cash : o.cost <= p.cash - reserve);
      if (!ok.length) {
        // 땅만이라도 사기
        const land = pd.options.find((o) => o.level === 1 && o.cost <= p.cash - 50);
        return land ? { type: 'build', level: 1 } : { type: 'pass' };
      }
      return { type: 'build', level: ok[ok.length - 1].level };
    }
    case 'party':
      return { type: 'partyResult', result: botResult(pd.game, pd.seed) };
    case 'minigame':
      return { type: 'minigame', result: botResult(pd.game, pd.seed) };
    case 'takeover':
      return pd.cost <= p.cash - 300 && rand() < 0.85 ? { type: 'takeover' } : { type: 'pass' };
    case 'select': {
      const tiles = [...pd.tiles];
      if (pd.kind === 'festival') tiles.sort((a, b) => g.toll(b) - g.toll(a));
      else if (pd.kind === 'startBonus') tiles.sort((a, b) => BOARD[b].price - BOARD[a].price);
      else if (pd.kind === 'forcesell') tiles.sort((a, b) => g.investment(b) - g.investment(a));
      return { type: 'select', tile: tiles[0] };
    }
  }
  return { type: 'pass' };
}
