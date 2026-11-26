// 이벤트 연출 예상 시간(ms). 서버는 봇/제한시간 계산에, 클라이언트는 연출에 같은 기준을 씁니다.
export const ANIM = { dice: 1300, step: 230, moveBase: 200, jump: 700, card: 1800, build: 400, gameover: 500, minigame: 1200, result: 2000, news: 2600 };

export function animDuration(events) {
  let ms = 0;
  for (const e of events || []) {
    if (e.type === 'dice') ms += ANIM.dice;
    else if (e.type === 'move') ms += ANIM.step * e.path.length + ANIM.moveBase;
    else if (e.type === 'jump') ms += ANIM.jump;
    else if (e.type === 'card') ms += ANIM.card;
    else if (e.type === 'takeover' || e.type === 'build') ms += ANIM.build;
    else if (e.type === 'gameover') ms += ANIM.gameover;
    else if (e.type === 'minigame') ms += ANIM.minigame;
    else if (e.type === 'minigameResult') ms += ANIM.result;
    else if (e.type === 'news') ms += ANIM.news;
  }
  return ms;
}
