import { BOARD, GROUPS, LEVEL_NAMES, BUILD_COST_MULT, TOLL_MULT, CARDS, LINES, TITLES } from './board.js';
import { MINIGAMES, MINIGAME_IDS, GRADES, grade as gradeMinigame, scoreValue, botResult } from './minigames.js';

export const START_CASH = 1500;
export const SALARY = 300;
export const ISLAND_TURNS = 3;
export const ESCAPE_FEE = 100;
export const MAX_ROUNDS = 30;
const N = BOARD.length;

const round10 = (v) => Math.round(v / 10) * 10;
const fmt = (v) => `${v.toLocaleString('ko-KR')}만`;

const BOT_THANKS = ['감사합니다 고객님 ^^', '돈 냄새 좋다~', '삥 뜯기 성공 ㅋ', '다음에 또 오세요~', '0과 1로 된 지갑이 웃는다', '계산은 정확하게 ^^', '이 돈으로 램 업그레이드 해야지'];
const BOT_SAD = ['내 땅... 내 땅이...', '이거 버그 아님?', '재부팅하고 싶다', '0101 울음 0101', '신고합니다 (어디에?)'];

export class GameError extends Error {}

export class Game {
  constructor(players, opts = {}) {
    this.rand = opts.rand || Math.random;
    this.maxRounds = opts.maxRounds || MAX_ROUNDS;
    this.players = players.map((p, idx) => ({
      id: p.id, name: p.name, color: p.color, char: p.char || 'chick', isBot: !!p.isBot, idx,
      cash: START_CASH, pos: 0, alive: true, island: 0, travel: false,
      cards: [], laps: 0, doubles: 0, sleep: 0, title: null,
    }));
    this.tiles = BOARD.map(() => ({ owner: null, level: 0, festival: false }));
    this.turn = 0;
    this.round = 1;
    this.phase = 'roll';
    this.pending = null;
    this.extraTurn = false;
    this.lastDice = null;
    this.events = [];
    this.log = [];
    this.jackpot = 0;
    this.winner = null;
    this.winReason = null;
    this.version = 0;
    this.addLog(`게임 시작! ${this.cur().name}님 선빵 ㄱㄱ`);
  }

  // ---------- 직렬화 (Supabase에 저장) ----------
  static SAVED = ['players', 'tiles', 'turn', 'round', 'phase', 'pending', 'extraTurn', 'lastDice', 'log', 'winner', 'winReason', 'version', 'maxRounds', 'jackpot'];

  toJSON() {
    const o = {};
    for (const k of Game.SAVED) o[k] = this[k];
    return o;
  }

  static fromJSON(data, opts = {}) {
    const g = Object.create(Game.prototype);
    g.rand = opts.rand || Math.random;
    g.events = [];
    for (const k of Game.SAVED) g[k] = structuredClone(data[k]);
    g.jackpot = g.jackpot || 0;
    return g;
  }

  // ---------- 유틸 ----------
  botSays(bot, lines) {
    if (this.rand() < 0.65) this.addLog(`🤖 ${bot.name}: "${lines[Math.floor(this.rand() * lines.length)]}"`);
  }
  cur() { return this.players[this.turn]; }
  player(id) { return this.players.find((p) => p.id === id); }
  emit(ev) { this.events.push(ev); }
  addLog(msg) {
    this.log.push(msg);
    if (this.log.length > 60) this.log.shift();
    this.emit({ type: 'log', msg });
  }
  flush() { const e = this.events; this.events = []; return e; }

  investment(i) {
    const b = BOARD[i], st = this.tiles[i];
    if (!st.owner) return 0;
    if (b.type === 'tourist') return b.price;
    let sum = 0;
    for (let l = 1; l <= st.level; l++) sum += round10(b.price * BUILD_COST_MULT[l]);
    return sum;
  }
  levelCost(i, level) { return round10(BOARD[i].price * BUILD_COST_MULT[level]); }
  ownedBy(pid) { return this.tiles.map((t, i) => i).filter((i) => this.tiles[i].owner === pid); }
  groupComplete(group, pid) {
    return BOARD.every((b, i) => b.group !== group || this.tiles[i].owner === pid);
  }
  toll(i) {
    const b = BOARD[i], st = this.tiles[i];
    if (!st.owner) return 0;
    if (b.type === 'tourist') {
      const n = BOARD.filter((x, j) => x.type === 'tourist' && this.tiles[j].owner === st.owner).length;
      return 50 * 2 ** (n - 1);
    }
    let v = b.price * TOLL_MULT[st.level];
    if (st.festival) v *= 2;
    if (this.groupComplete(b.group, st.owner)) v *= 1.5;
    return round10(v);
  }
  assets(p) {
    return p.cash + this.ownedBy(p.id).reduce((s, i) => s + this.investment(i), 0);
  }

  // ---------- 액션 처리 ----------
  act(pid, a) {
    if (this.phase === 'gameover') throw new GameError('게임이 끝났습니다.');
    if (this.phase === 'party') {
      if (!a || a.type !== 'partyResult') throw new GameError('다같이 미션 중이에요!');
      this.submitParty(pid, a.result || {});
      this.version++;
      return;
    }
    const p = this.cur();
    if (!p || p.id !== pid) throw new GameError('당신의 차례가 아닙니다.');
    const type = a && a.type;
    switch (this.phase) {
      case 'roll':
        if (type === 'roll') this.roll(p, a.parity);
        else if (type === 'escape') this.escape(p, false);
        else if (type === 'escapeCard') this.escape(p, true);
        else throw new GameError('지금은 주사위를 굴릴 차례입니다.');
        break;
      case 'travel':
        if (type === 'travel') this.doTravel(p, a.tile);
        else if (type === 'pass') { p.travel = false; this.phase = 'roll'; this.addLog(`${p.name}님 포탈 무시하고 걸어갑니다 🚶`); }
        else throw new GameError('여행지를 선택하세요.');
        break;
      case 'build':
        if (type === 'build') this.doBuild(p, a.level);
        else if (type === 'pass') this.afterLanding();
        else throw new GameError('건설 여부를 선택하세요.');
        break;
      case 'takeover':
        if (type === 'takeover') this.doTakeover(p);
        else if (type === 'pass') this.afterLanding();
        else throw new GameError('인수 여부를 선택하세요.');
        break;
      case 'minigame':
        if (type === 'minigame') this.finishMinigame(p, a.result || {});
        else if (type === 'pass') this.finishMinigame(p, { giveUp: true });
        else throw new GameError('미니게임을 끝내주세요.');
        break;
      case 'select':
        if (type === 'select') this.doSelect(p, a.tile);
        else if (type === 'pass') this.afterLanding();
        else throw new GameError('칸을 선택하세요.');
        break;
      default:
        throw new GameError('알 수 없는 상태');
    }
    this.version++;
  }

  rollDice(parity) {
    const r = () => 1 + Math.floor(this.rand() * 6);
    let d1 = r(), d2 = r();
    // 홀/짝 조절: 원하는 쪽이 나올 확률을 높여준다 (약 75%)
    if ((parity === 'odd' || parity === 'even') && this.rand() < 0.5) {
      for (let k = 0; k < 10; k++) {
        const s = d1 + d2;
        if ((parity === 'odd') === (s % 2 === 1)) break;
        d1 = r(); d2 = r();
      }
    }
    return [d1, d2];
  }

  roll(p, parity) {
    let [d1, d2] = this.rollDice(parity);
    if (p.char === 'bunny' && d1 !== d2 && this.rand() < 0.12) {
      d2 = d1;
      this.addLog(`🐰 ${p.name}님 토끼 점프! 주사위가 더블로 변신`);
    }
    const dbl = d1 === d2;
    this.lastDice = [d1, d2];
    this.emit({ type: 'dice', pid: p.id, d: [d1, d2] });
    this.addLog(`${p.name}: 🎲 ${d1} + ${d2} = ${d1 + d2}${dbl ? ' (더블 개꿀!)' : ''}`);

    if (p.island > 0) {
      if (dbl) {
        p.island = 0;
        this.extraTurn = false;
        this.addLog(`${p.name}님 더블로 화장실 탈출! 시원~ 🚽✨`);
      } else {
        p.island--;
        if (p.island > 0) {
          this.addLog(`${p.name}님 아직 화장실... 끄응 (남은 ${p.island}턴)`);
          this.extraTurn = false;
          return this.endTurn();
        }
        this.addLog(`${p.name}님 드디어 해결하고 나옵니다 😮‍💨`);
        this.extraTurn = false;
      }
    } else if (dbl) {
      p.doubles++;
      if (p.doubles >= 3) {
        this.addLog(`${p.name}님 더블 3연속에 너무 흥분해서 배탈! 화장실 직행 🚽`);
        this.sendToIsland(p);
        return this.endTurn();
      }
      this.extraTurn = true;
    } else {
      this.extraTurn = false;
    }
    this.moveSteps(p, d1 + d2);
    this.land(p);
  }

  escape(p, useCard) {
    if (p.island <= 0) throw new GameError('무인도에 있지 않습니다.');
    if (useCard) {
      const k = p.cards.indexOf('escape');
      if (k < 0) throw new GameError('탈출권이 없습니다.');
      p.cards.splice(k, 1);
      this.addLog(`${p.name}님 비상 휴지로 화장실 탈출! 🧻`);
    } else {
      if (p.cash < ESCAPE_FEE) throw new GameError('돈이 부족합니다.');
      p.cash -= ESCAPE_FEE;
      this.emit({ type: 'money', pid: p.id, delta: -ESCAPE_FEE });
      this.addLog(`${p.name}님 열쇠공 불러서 ${fmt(ESCAPE_FEE)} 내고 탈출 🔑`);
    }
    p.island = 0;
  }

  moveSteps(p, n) {
    const path = [];
    const dir = n >= 0 ? 1 : -1;
    for (let k = 0; k < Math.abs(n); k++) {
      p.pos = (p.pos + dir + N) % N;
      path.push(p.pos);
      if (dir > 0 && p.pos === 0) {
        p.laps++;
        const pay = SALARY + (p.char === 'chick' ? 50 : 0);
        p.cash += pay;
        this.emit({ type: 'money', pid: p.id, delta: pay });
        this.addLog(`${p.name}님 월급 ${fmt(pay)} 입금!${p.char === 'chick' ? ' (병아리 성과급 포함)' : ''} (곧 스쳐 지나갈 예정) 💸`);
      }
    }
    this.emit({ type: 'move', pid: p.id, path });
  }

  moveTo(p, target) { this.moveSteps(p, (target - p.pos + N) % N); }

  sendToIsland(p) {
    p.pos = 8;
    p.island = p.char === 'frog' ? 2 : ISLAND_TURNS;
    p.doubles = 0;
    this.extraTurn = false;
    this.emit({ type: 'jump', pid: p.id, to: 8 });
  }

  // ---------- 도착 처리 ----------
  land(p) {
    const i = p.pos, b = BOARD[i], st = this.tiles[i];
    this.pending = null;
    switch (b.type) {
      case 'start': {
        const tiles = this.ownedBy(p.id).filter((j) => BOARD[j].type === 'city' && this.tiles[j].level < this.maxBuildLevel(p));
        if (tiles.length) {
          this.addLog(`${p.name}님 출발 칸 정확히 도착! 내 땅 하나 공짜 업그레이드 ㄱ`);
          return this.select(p, 'startBonus', tiles, '무료로 한 단계 건설할 도시를 선택하세요');
        }
        return this.afterLanding();
      }
      case 'city':
      case 'tourist': {
        if (!st.owner) return this.offerBuild(p, i);
        if (st.owner === p.id) return this.offerBuild(p, i);
        const owner = this.player(st.owner);
        this.payToll(p, owner, i);
        if (!p.alive) return this.afterLanding();
        // 반사 거울로 땅 주인이 파산하면 땅이 사라졌을 수 있음
        if (!owner.alive || st.owner !== owner.id) return this.afterLanding();
        if (b.type === 'city' && st.level < 5 && owner.char === 'ghost' && this.rand() < 0.3) {
          this.addLog(`👻 ${owner.name}님의 유령 저주! 이 땅은 오늘 강탈 불가`);
          return this.afterLanding();
        }
        if (b.type === 'city' && st.level < 5) {
          const cost = this.investment(i) * 2;
          if (p.cash >= cost) {
            this.phase = 'takeover';
            this.pending = { kind: 'takeover', tile: i, cost, owner: owner.id };
            return;
          }
        }
        return this.afterLanding();
      }
      case 'card':
        return this.drawCard(p);
      case 'minigame':
        this.addLog(`🎮 ${p.name}님 돌발 미션 발생! 도망칠 수 없다`);
        return this.startMinigame(p);
      case 'island':
        this.addLog(`${p.name}님 화장실에 갇혔습니다! 휴지가 없다... 🚽 (${p.char === 'frog' ? '개구리라 2' : ISLAND_TURNS}턴)`);
        this.sendToIsland(p);
        return this.afterLanding();
      case 'festival': {
        if (this.jackpot > 0) {
          const jp = this.jackpot;
          this.jackpot = 0;
          p.cash += jp;
          this.emit({ type: 'jackpot', pid: p.id, amount: jp });
          this.emit({ type: 'money', pid: p.id, delta: jp });
          this.addLog(`💰💰 ${p.name}님 잭팟 터짐!!! 모두가 뜯긴 돈 ${fmt(jp)} 싹쓸이`);
        }
        const tiles = this.ownedBy(p.id).filter((j) => BOARD[j].type === 'city');
        if (tiles.length) {
          this.addLog(`${p.name}님 파티각! 🪩`);
          return this.select(p, 'festival', tiles, '축제를 개최할 도시를 선택하세요 (통행료 2배)');
        }
        this.addLog(`${p.name}님 파티 열 땅이 없어서 혼자 춤춥니다 🕺`);
        return this.afterLanding();
      }
      case 'travel':
        p.travel = true;
        this.addLog(`${p.name}님 포탈 획득! 다음 턴에 아무 데나 순간이동 🌀`);
        return this.afterLanding();
      case 'tax': {
        const tax = round10(this.ownedBy(p.id).reduce((s, j) => s + this.investment(j), 0) * 0.1);
        if (tax > 0) {
          this.addLog(`${p.name}님 통장 털림... 부동산 세금 ${fmt(tax)} 증발 💸`);
          this.transfer(p, null, tax);
        } else this.addLog(`${p.name}님은 털릴 것도 없음 ㅋㅋ`);
        return this.afterLanding();
      }
    }
    return this.afterLanding();
  }

  maxBuildLevel(p) { return p.laps >= 1 ? 4 : 3; }

  offerBuild(p, i) {
    const b = BOARD[i], st = this.tiles[i];
    const options = [];
    if (b.type === 'tourist') {
      if (!st.owner && p.cash >= b.price) options.push({ level: 1, cost: b.price });
    } else if (st.level === 4) {
      const c = this.levelCost(i, 5);
      if (p.cash >= c) options.push({ level: 5, cost: c });
    } else if (st.level < 4) {
      let cost = 0;
      for (let l = st.level + 1; l <= this.maxBuildLevel(p); l++) {
        cost += this.levelCost(i, l);
        const c = p.char === 'penguin' ? round10(cost * 0.9) : cost;
        if (p.cash >= c) options.push({ level: l, cost: c });
      }
    }
    if (!options.length) {
      if (!st.owner) this.addLog(`${p.name}님 ${b.name} 살 돈 없음... 눈물의 아이쇼핑 🥲`);
      return this.afterLanding();
    }
    this.phase = 'build';
    this.pending = { kind: 'build', tile: i, from: st.level, options, hotelLocked: p.laps < 1 && b.type === 'city' && st.level < 4 };
  }

  doBuild(p, level) {
    const pd = this.pending;
    const opt = pd && pd.options.find((o) => o.level === level);
    if (!opt) throw new GameError('건설할 수 없는 단계입니다.');
    const i = pd.tile, st = this.tiles[i];
    if (p.cash < opt.cost) throw new GameError('돈이 부족합니다.');
    p.cash -= opt.cost;
    this.emit({ type: 'money', pid: p.id, delta: -opt.cost });
    st.owner = p.id;
    const prev = st.level;
    st.level = level;
    this.emit({ type: 'build', pid: p.id, tile: i, level });
    if (level === 5) this.addLog(`🏛️ ${p.name}님 ${BOARD[i].name}에 랜드마크 박음! 플렉스~ (강탈 불가)`);
    else if (prev === 0 && BOARD[i].type === 'tourist') this.addLog(`${p.name}님 관광지 ${BOARD[i].name} 사장님 등극! 🎡`);
    else this.addLog(`${p.name}님 ${BOARD[i].name}에 ${LEVEL_NAMES[level]}까지 뚝딱 (-${fmt(opt.cost)})`);
    if (this.checkWin()) return;
    this.afterLanding();
  }

  doTakeover(p) {
    const pd = this.pending;
    const i = pd.tile, st = this.tiles[i];
    const owner = this.player(st.owner);
    if (p.cash < pd.cost) throw new GameError('돈이 부족합니다.');
    p.cash -= pd.cost;
    owner.cash += pd.cost;
    this.emit({ type: 'money', pid: p.id, delta: -pd.cost });
    this.emit({ type: 'money', pid: owner.id, delta: pd.cost });
    st.owner = p.id;
    this.emit({ type: 'takeover', pid: p.id, from: owner.id, tile: i });
    this.addLog(`💥 ${p.name}님이 ${owner.name}님의 ${BOARD[i].name}을(를) ${fmt(pd.cost)}에 강탈! (${owner.name}: 어이없음)`);
    if (owner.isBot) this.botSays(owner, BOT_SAD);
    if (this.checkWin()) return;
    this.offerBuild(p, i);
  }

  select(p, kind, tiles, prompt) {
    this.phase = 'select';
    this.pending = { kind, tiles, prompt };
  }

  doSelect(p, tile) {
    const pd = this.pending;
    if (!pd || !pd.tiles.includes(tile)) throw new GameError('선택할 수 없는 칸입니다.');
    const st = this.tiles[tile], b = BOARD[tile];
    if (pd.kind === 'festival') {
      this.tiles.forEach((x) => { x.festival = false; });
      st.festival = true;
      this.emit({ type: 'festival', tile });
      this.addLog(`🎉 ${b.name}에서 파티 시작! 통행료 2배 뿜뿜`);
    } else if (pd.kind === 'startBonus') {
      st.level++;
      this.emit({ type: 'build', pid: p.id, tile, level: st.level });
      this.addLog(`${p.name}님 ${b.name}에 ${LEVEL_NAMES[st.level]} 공짜로 뚝딱 🔨`);
    } else if (pd.kind === 'forcesell') {
      const owner = this.player(st.owner);
      const refund = round10(this.investment(tile) * 0.5);
      owner.cash += refund;
      this.emit({ type: 'money', pid: owner.id, delta: refund });
      st.owner = null; st.level = 0; st.festival = false;
      this.emit({ type: 'sold', tile });
      this.addLog(`😈 ${p.name}님의 건물주 갑질! ${owner.name}님의 ${b.name} 강제 매각 (${owner.name} +${fmt(refund)})`);
    }
    if (this.checkWin()) return;
    this.afterLanding();
  }

  // ---------- 미니게임 미션 ----------
  startMinigame(p) {
    const game = MINIGAME_IDS[Math.floor(this.rand() * MINIGAME_IDS.length)];
    const seed = Math.floor(this.rand() * 2 ** 31);
    this.phase = 'minigame';
    this.pending = { kind: 'minigame', game, seed };
    this.emit({ type: 'minigame', pid: p.id, game });
    this.addLog(`${MINIGAMES[game].emoji} ${p.name}님의 미션: [${MINIGAMES[game].name}] ${MINIGAMES[game].how}`);
  }

  finishMinigame(p, result) {
    const pd = this.pending;
    const g = result.giveUp ? 'F' : gradeMinigame(pd.game, pd.seed, result);
    const info = { ...GRADES[g] };
    if (p.char === 'pig' && info.reward > 0) info.reward = round10(info.reward * 1.5);
    this.emit({ type: 'minigameResult', pid: p.id, game: pd.game, grade: g, reward: info.reward });
    if (info.reward > 0) {
      p.cash += info.reward;
      this.emit({ type: 'money', pid: p.id, delta: info.reward });
      this.addLog(`🏅 ${p.name}님 미션 ${g}등급 [${info.title}]! 상금 +${fmt(info.reward)}`);
    } else {
      this.addLog(result.giveUp ? `😴 ${p.name}님 미션 잠수... 벌금 ${fmt(-info.reward)}` : `🤦 ${p.name}님 미션 F등급 [${info.title}]... 벌금 ${fmt(-info.reward)}`);
      this.transfer(p, null, -info.reward);
    }
    this.afterLanding();
  }

  // ---------- 다같이 미션 (모든 플레이어가 동시에 참가) ----------
  startParty() {
    const game = MINIGAME_IDS[Math.floor(this.rand() * MINIGAME_IDS.length)];
    const seed = Math.floor(this.rand() * 2 ** 31);
    this.phase = 'party';
    this.pending = { kind: 'party', game, seed, results: {} };
    // 봇은 바로 제출
    for (const x of this.players) {
      if (!x.alive || !x.isBot) continue;
      const r = botResult(game, seed, this.rand);
      this.pending.results[x.id] = { grade: gradeMinigame(game, seed, r), score: scoreValue(game, seed, r) };
    }
    this.emit({ type: 'party', game });
    this.addLog(`🎉 ${this.round}라운드 기념 다같이 미션! [${MINIGAMES[game].name}] 1등 +200만, 꼴찌 벌금 -50만`);
    if (this.players.filter((x) => x.alive).every((x) => this.pending.results[x.id])) this.finishParty();
  }

  submitParty(pid, result) {
    const p = this.player(pid);
    const pd = this.pending;
    if (!p || !p.alive) throw new GameError('참가할 수 없습니다.');
    if (pd.results[pid]) throw new GameError('이미 제출했어요.');
    pd.results[pid] = result.giveUp ? { grade: 'F', score: -1e9 } : { grade: gradeMinigame(pd.game, pd.seed, result), score: scoreValue(pd.game, pd.seed, result) };
    if (this.players.filter((x) => x.alive).every((x) => pd.results[x.id])) this.finishParty();
  }

  // 제한시간이 지나면 안 낸 사람은 F 처리
  forceFinishParty() {
    const pd = this.pending;
    for (const x of this.players) if (x.alive && !pd.results[x.id]) pd.results[x.id] = { grade: 'F', score: -1e9, afk: true };
    this.finishParty();
  }

  finishParty() {
    const pd = this.pending;
    const rankOf = { S: 0, A: 1, B: 2, F: 3 };
    const ranking = this.players.filter((x) => x.alive && pd.results[x.id])
      .map((x) => ({ pid: x.id, ...pd.results[x.id] }))
      .sort((a, b) => (rankOf[a.grade] - rankOf[b.grade]) || (b.score - a.score));
    ranking.forEach((r, k) => {
      const x = this.player(r.pid);
      r.prize = 0;
      if (k === 0) r.prize = 200;
      else if (k === 1 && ranking.length > 2) r.prize = 80;
      else if (k === ranking.length - 1) r.prize = -50;
      if (r.prize > 0) { x.cash += r.prize; this.emit({ type: 'money', pid: x.id, delta: r.prize }); }
    });
    this.emit({ type: 'partyResult', game: pd.game, ranking });
    this.addLog(`🏁 다같이 미션 결과: ${ranking.map((r, k) => `${k + 1}등 ${this.player(r.pid).name}(${r.grade})`).join(', ')}`);
    for (const r of ranking) if (r.prize < 0) this.transfer(this.player(r.pid), null, -r.prize);
    this.pending = null;
    if (this.checkWin()) return;
    const cur = this.cur();
    if (!cur.alive) return this.endTurn();
    this.phase = cur.travel ? 'travel' : 'roll';
    this.emit({ type: 'turn', pid: cur.id });
  }

  // ---------- 라운드 속보 (전원에게 영향) ----------
  roundNews() {
    if (this.rand() > 0.45) return;
    const alive = this.players.filter((x) => x.alive);
    const NEWS = [
      { t: '📰 속보: 비트코인 떡상! 전원 +100만', fn: () => alive.forEach((x) => { x.cash += 100; this.emit({ type: 'money', pid: x.id, delta: 100 }); }) },
      { t: '📰 속보: 비둘기 떼 습격으로 전원 세탁비 -30만', fn: () => alive.forEach((x) => this.transfer(x, null, 30)) },
      { t: '📰 속보: 엄마 등장! 제일 부자가 모두에게 용돈 40만씩', fn: () => {
        const rich = [...alive].sort((a, b) => this.assets(b) - this.assets(a))[0];
        alive.forEach((x) => { if (x !== rich && rich.alive) this.transfer(rich, x, 40); });
      } },
      { t: '📰 속보: 외계인 관광객 방문! 화성·달나라 주인 +150만', fn: () => {
        [30, 31].forEach((i) => { const o = this.tiles[i].owner && this.player(this.tiles[i].owner); if (o && o.alive) { o.cash += 150; this.emit({ type: 'money', pid: o.id, delta: 150 }); } });
      } },
      { t: '📰 속보: 전국 치킨값 인상... 전원 야식비 -20만', fn: () => alive.forEach((x) => this.transfer(x, null, 20)) },
      { t: '📰 속보: 꼴찌에게 동정 여론 폭발! 가난한 사람 +120만', fn: () => {
        const poor = [...alive].sort((a, b) => this.assets(a) - this.assets(b))[0];
        poor.cash += 120; this.emit({ type: 'money', pid: poor.id, delta: 120 });
      } },
      { t: '📰 속보: 오늘은 월요일... 월요일·출근길 통행료 내던 사람들 대신 땅 주인 우울 -50만', fn: () => {
        [14, 15].forEach((i) => { const o = this.tiles[i].owner && this.player(this.tiles[i].owner); if (o && o.alive) this.transfer(o, null, 50); });
      } },
    ];
    const n = NEWS[Math.floor(this.rand() * NEWS.length)];
    this.emit({ type: 'news', text: n.t });
    this.addLog(n.t);
    n.fn();
  }

  doTravel(p, tile) {
    tile = Number(tile);
    if (!Number.isInteger(tile) || tile < 0 || tile >= N || tile === 24) throw new GameError('갈 수 없는 곳입니다.');
    p.travel = false;
    this.extraTurn = false;
    this.addLog(`🌀 ${p.name}님 ${BOARD[tile].name}(으)로 순간이동! 슝~`);
    this.moveTo(p, tile);
    this.land(p);
  }

  drawCard(p) {
    const total = CARDS.reduce((s, c) => s + c.w, 0);
    let r = this.rand() * total, card = CARDS[0];
    for (const c of CARDS) { r -= c.w; if (r < 0) { card = c; break; } }
    this.emit({ type: 'card', pid: p.id, card: { id: card.id, name: card.name, desc: card.desc, rarity: card.rarity } });
    this.addLog(`🃏 ${p.name}: [${card.name}] ${card.desc}`);
    switch (card.id) {
      case 'angel': case 'discount': case 'escape':
        p.cards.push(card.id);
        return this.afterLanding();
      case 'bonus':
        p.cash += 200; this.emit({ type: 'money', pid: p.id, delta: 200 });
        return this.afterLanding();
      case 'donate':
        this.transfer(p, null, 100);
        return this.afterLanding();
      case 'mission':
        return this.startMinigame(p);
      case 'mirror':
        p.cards.push('mirror');
        return this.afterLanding();
      case 'swap': {
        const others = this.players.filter((x) => x.alive && x !== p);
        const o = others[Math.floor(this.rand() * others.length)];
        if (!o) return this.afterLanding();
        const tmp = p.pos; p.pos = o.pos; o.pos = tmp;
        this.emit({ type: 'jump', pid: p.id, to: p.pos });
        this.emit({ type: 'jump', pid: o.id, to: o.pos });
        this.addLog(`🔄 ${p.name}님과 ${o.name}님 위치 체인지! (${o.name}: 여긴 어디...?)`);
        return this.land(p);
      }
      case 'cashswap': {
        const others = this.players.filter((x) => x.alive && x !== p);
        const o = others[Math.floor(this.rand() * others.length)];
        if (!o) return this.afterLanding();
        const d = o.cash - p.cash;
        [p.cash, o.cash] = [o.cash, p.cash];
        this.emit({ type: 'money', pid: p.id, delta: d });
        this.emit({ type: 'money', pid: o.id, delta: -d });
        this.addLog(`🏦💥 은행 전산 오류! ${p.name}님과 ${o.name}님 통장이 바뀌었습니다 (${d >= 0 ? `${p.name} 개이득` : `${p.name} 손해 ㅋㅋ`})`);
        return this.afterLanding();
      }
      case 'pigeon':
        this.transfer(p, null, 30);
        if (p.alive && p.island === 0) { this.extraTurn = true; this.addLog(`🐦 ${p.name}님 비둘기 똥은 길조! 한 번 더 굴립니다`); }
        return this.afterLanding();
      case 'sleep':
        p.sleep = 1;
        this.addLog(`😴 ${p.name}님 다음 턴 늦잠 확정 (알람 5개 무시)`);
        this.extraTurn = false;
        return this.afterLanding();
      case 'wifi': {
        const to = Math.floor(this.rand() * N);
        p.pos = to;
        this.emit({ type: 'jump', pid: p.id, to });
        this.addLog(`📶 ${p.name}님 와이파이 끊겼다 연결되니 ${BOARD[to].name}에 와 있음`);
        return this.land(p);
      }
      case 'refund': {
        const amt = round10(this.jackpot / 2);
        if (amt > 0) {
          this.jackpot -= amt;
          p.cash += amt;
          this.emit({ type: 'money', pid: p.id, delta: amt });
          this.addLog(`🧾 ${p.name}님 연말정산 환급 +${fmt(amt)} (잭팟 반띵)`);
        } else this.addLog(`🧾 ${p.name}님 환급액 0원... 잭팟이 텅 비었음`);
        return this.afterLanding();
      }
      case 'robin': {
        const rich = this.players.filter((x) => x.alive && x !== p).sort((a, b) => b.cash - a.cash)[0];
        if (rich && rich.cash > 0) {
          this.addLog(`🏹 ${p.name}님이 ${rich.name}님 지갑에서 100만 슬쩍! (정의 구현)`);
          this.transfer(rich, p, 100);
        }
        return this.afterLanding();
      }
      case 'title': {
        p.title = TITLES[Math.floor(this.rand() * TITLES.length)];
        this.addLog(`📛 ${p.name}님의 새 칭호: [${p.title}]`);
        return this.afterLanding();
      }
      case 'noise': {
        const mine = this.ownedBy(p.id).filter((j) => BOARD[j].type === 'city' && this.tiles[j].level >= 2 && this.tiles[j].level < 5)
          .sort((a, b) => this.tiles[b].level - this.tiles[a].level);
        if (mine.length) {
          const j = mine[0];
          this.tiles[j].level--;
          this.emit({ type: 'build', pid: p.id, tile: j, level: this.tiles[j].level });
          this.addLog(`📢 층간소음 민원으로 ${p.name}님의 ${BOARD[j].name} 한 층 철거... 쿵쿵쿵 죄송합니다`);
        } else this.addLog(`📢 ${p.name}님 민원 받을 건물도 없음. 오히려 다행?`);
        return this.afterLanding();
      }
      case 'dripfail':
        this.transfer(p, null, 50);
        return this.afterLanding();
      case 'birthday': {
        for (const o of this.players) {
          if (o === p || !o.alive) continue;
          this.transfer(o, p, 50);
        }
        if (this.checkWin()) return;
        return this.afterLanding();
      }
      case 'gostart':
        this.moveTo(p, 0);
        return this.land(p);
      case 'goisland':
        this.sendToIsland(p);
        return this.afterLanding();
      case 'gotravel':
        this.moveTo(p, 24);
        return this.land(p);
      case 'back3':
        this.moveSteps(p, -3);
        return this.land(p);
      case 'festival': {
        const tiles = this.ownedBy(p.id).filter((j) => BOARD[j].type === 'city');
        if (tiles.length) return this.select(p, 'festival', tiles, '축제를 개최할 도시를 선택하세요');
        return this.afterLanding();
      }
      case 'forcesell': {
        const tiles = this.tiles.map((x, j) => j).filter((j) => this.tiles[j].owner && this.tiles[j].owner !== p.id && BOARD[j].type === 'city' && this.tiles[j].level < 5);
        if (tiles.length) return this.select(p, 'forcesell', tiles, '강제 매각시킬 상대 도시를 선택하세요');
        this.addLog('갑질할 대상이 없음... 착하게 살자 😇');
        return this.afterLanding();
      }
      case 'typhoon': {
        const tiles = this.tiles.map((x, j) => j).filter((j) => this.tiles[j].owner && this.tiles[j].owner !== p.id && BOARD[j].type === 'city' && this.tiles[j].level >= 2 && this.tiles[j].level < 5);
        if (tiles.length) {
          const j = tiles[Math.floor(this.rand() * tiles.length)];
          this.tiles[j].level--;
          this.emit({ type: 'build', pid: this.tiles[j].owner, tile: j, level: this.tiles[j].level });
          this.addLog(`🤪 중2병이 ${BOARD[j].name}을(를) 덮쳐 건물 한 층이 흑염룡에게 먹혔습니다!`);
        } else this.addLog('중2병이 스스로 치유되었습니다. 다행...');
        return this.afterLanding();
      }
    }
    return this.afterLanding();
  }

  // ---------- 돈 ----------
  payToll(p, owner, i) {
    let amt = this.toll(i);
    if (owner.char === 'bear') amt = round10(amt * 1.1);
    if (p.char === 'cat') amt = round10(amt * 0.9);
    const b = BOARD[i];
    if (p.cards.includes('mirror') && amt > 0) {
      p.cards.splice(p.cards.indexOf('mirror'), 1);
      this.addLog(`🪞 반사!!! ${p.name}님 대신 ${owner.name}님이 통행료 ${fmt(amt)}을 냅니다 ㅋㅋㅋ`);
      this.emit({ type: 'toll', pid: owner.id, to: p.id, tile: i, amount: amt });
      this.transfer(owner, p, amt);
      return;
    }
    if (p.cards.includes('angel')) {
      p.cards.splice(p.cards.indexOf('angel'), 1);
      this.addLog(`👩 ${p.name}님 엄마 카드 발동! ${b.name} 통행료 ${fmt(amt)} 엄마가 계산함`);
      return;
    }
    if (p.cards.includes('discount')) {
      p.cards.splice(p.cards.indexOf('discount'), 1);
      amt = round10(amt / 2);
      this.addLog(`🏷️ ${p.name}님 단골 쿠폰으로 반값!`);
    }
    this.addLog(`${p.name}님 → ${owner.name}님: ${b.name} 통행료 ${fmt(amt)} 삥 뜯김`);
    this.emit({ type: 'toll', pid: p.id, to: owner.id, tile: i, amount: amt });
    this.transfer(p, owner, amt);
    if (owner.isBot && amt > 0) this.botSays(owner, BOT_THANKS);
  }

  transfer(from, to, amt) {
    if (from.cash < amt) this.liquidate(from, amt);
    if (from.cash < amt) {
      const paid = from.cash;
      if (to) { to.cash += paid; this.emit({ type: 'money', pid: to.id, delta: paid }); } else this.jackpot += paid;
      this.bankrupt(from);
      return false;
    }
    from.cash -= amt;
    this.emit({ type: 'money', pid: from.id, delta: -amt });
    if (to) { to.cash += amt; this.emit({ type: 'money', pid: to.id, delta: amt }); } else this.jackpot += amt;
    return true;
  }

  liquidate(p, need) {
    const owned = this.ownedBy(p.id).sort((a, b) => this.investment(a) - this.investment(b));
    for (const i of owned) {
      if (p.cash >= need) break;
      const v = round10(this.investment(i) * 0.5);
      p.cash += v;
      const st = this.tiles[i];
      st.owner = null; st.level = 0; st.festival = false;
      this.emit({ type: 'sold', tile: i });
      this.addLog(`${p.name}님 돈이 없어서 ${BOARD[i].name}을(를) 중고마켓에 ${fmt(v)}에 급처 🥕`);
    }
  }

  bankrupt(p) {
    p.cash = 0;
    p.alive = false;
    p.cards = [];
    for (const i of this.ownedBy(p.id)) {
      const st = this.tiles[i];
      st.owner = null; st.level = 0; st.festival = false;
    }
    this.emit({ type: 'bankrupt', pid: p.id });
    this.addLog(`💸 ${p.name}님 파산! 통장이 텅장 됨 ㅠㅠ`);
    this.checkWin();
  }

  // ---------- 승리 조건 ----------
  checkWin() {
    if (this.phase === 'gameover') return true;
    const alive = this.players.filter((p) => p.alive);
    if (alive.length <= 1) return this.finish(alive[0] || null, '최후의 1인 (상대 전원 파산)');
    for (const p of alive) {
      const groups = Object.keys(GROUPS).filter((g) => this.groupComplete(g, p.id));
      if (groups.length >= 3) return this.finish(p, `트리플 독점 (${groups.map((g) => GROUPS[g].name).join(', ')})`);
      const li = LINES.findIndex((line) => line.every((i) => this.tiles[i].owner === p.id));
      if (li >= 0) return this.finish(p, `라인 독점 (${li + 1}번째 라인)`);
      const tours = BOARD.map((b, i) => i).filter((i) => BOARD[i].type === 'tourist');
      if (tours.every((i) => this.tiles[i].owner === p.id)) return this.finish(p, '관광지 독점');
    }
    return false;
  }

  finish(p, reason) {
    this.phase = 'gameover';
    this.pending = null;
    this.winner = p ? p.id : null;
    this.winReason = reason;
    this.emit({ type: 'gameover', winner: this.winner, reason });
    this.addLog(`🏆 ${p ? p.name : '없음'}님 승리! - ${reason}`);
    return true;
  }

  // ---------- 턴 진행 ----------
  afterLanding() {
    this.pending = null;
    if (this.checkWin()) return;
    this.endTurn();
  }

  endTurn() {
    if (this.phase === 'gameover') return;
    const p = this.cur();
    this.pending = null;
    if (p.alive && this.extraTurn && p.island === 0) {
      this.extraTurn = false;
      this.phase = p.travel ? 'travel' : 'roll';
      this.addLog(`${p.name}님 더블! 한 번 더 굴려 굴려~`);
      this.emit({ type: 'turn', pid: p.id });
      return;
    }
    p.doubles = 0;
    this.extraTurn = false;
    let next = this.turn;
    let wrapped = false;
    for (let k = 0; k < this.players.length * 2; k++) {
      next = (next + 1) % this.players.length;
      const np0 = this.players[next];
      if (np0.alive && np0.sleep > 0) {
        np0.sleep--;
        this.addLog(`😴 ${np0.name}님 늦잠 자느라 턴 패스... zzZ`);
        this.emit({ type: 'sleepSkip', pid: np0.id });
        if (next <= this.turn) wrapped = true;
        continue;
      }
      if (np0.alive) break;
    }
    const newRound = wrapped || next <= this.turn;
    if (newRound) this.round++;
    this.turn = next;
    if (newRound && this.round <= this.maxRounds) {
      if (this.round % 4 === 0 && this.players.filter((x) => x.alive).length > 1) return this.startParty();
      this.roundNews();
      if (this.checkWin()) return;
      if (!this.cur().alive) return this.endTurn();
    }
    if (this.round > this.maxRounds) {
      const alive = this.players.filter((x) => x.alive).sort((a, b) => this.assets(b) - this.assets(a));
      this.finish(alive[0], `${this.maxRounds}라운드 종료 - 총자산 1위 (${fmt(this.assets(alive[0]))})`);
      return;
    }
    const np = this.cur();
    this.phase = np.travel ? 'travel' : 'roll';
    this.emit({ type: 'turn', pid: np.id });
  }

  // ---------- 클라이언트용 상태 ----------
  publicState() {
    return {
      players: this.players.map((p) => ({ ...p, cards: [...p.cards], assets: this.assets(p) })),
      tiles: this.tiles.map((t, i) => ({ ...t, toll: this.toll(i), value: this.investment(i) })),
      turn: this.turn,
      current: this.cur().id,
      round: this.round,
      maxRounds: this.maxRounds,
      jackpot: this.jackpot || 0,
      phase: this.phase,
      pending: this.pending,
      lastDice: this.lastDice,
      winner: this.winner,
      winReason: this.winReason,
      log: this.log.slice(-40),
      version: this.version,
    };
  }
}

export { BOARD };
