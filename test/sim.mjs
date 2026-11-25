// 봇끼리 게임을 돌려 규칙 엔진을 검증합니다 (매 액션마다 직렬화/복원도 확인).
import { Game } from '../lib/game/engine.js';
import { botAction } from '../lib/game/bot.js';

const GAMES = 200;
const reasons = {};
let steps = 0, rounds = 0;
for (let n = 0; n < GAMES; n++) {
  let g = new Game([1, 2, 3, 4].map((i) => ({ id: 'p' + i, name: 'P' + i, color: '#fff' })));
  let k = 0;
  while (g.phase !== 'gameover' && k < 5000) {
    const p = g.cur();
    g.act(p.id, botAction(g, p));
    g.flush();
    g = Game.fromJSON(JSON.parse(JSON.stringify(g)));
    k++;
    if (g.players.some((x) => x.cash < 0)) throw new Error('negative cash');
    if (!g.cur().alive && g.phase !== 'gameover') throw new Error('dead player has the turn');
  }
  if (k >= 5000) throw new Error('stuck in ' + g.phase);
  steps += k; rounds += g.round;
  const r = g.winReason.split(' ')[0];
  reasons[r] = (reasons[r] || 0) + 1;
}
console.log('결과:', reasons, '평균 액션', steps / GAMES, '평균 라운드', (rounds / GAMES).toFixed(1));
