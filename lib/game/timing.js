// 이벤트 연출 예상 시간(ms). 서버는 봇/제한시간 계산에, 클라이언트는 연출에 같은 기준을 씁니다.
// 진행 속도 업: 연출 시간을 짧게 (클라이언트 연출은 이 값보다 조금 짧게 맞춤)
export const ANIM = { dice: 850, step: 160, moveBase: 120, jump: 500, card: 1250, build: 260, gameover: 500, minigame: 900, result: 1400, news: 2000 };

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
    else if (e.type === 'party') ms += ANIM.minigame;
    else if (e.type === 'partyResult') ms += 3000;
    else if (e.type === 'jackpot') ms += 1500;
    else if (e.type === 'sleepSkip') ms += 500;
  }
  return ms;
}
