import { BOARD, GROUPS, LEVEL_NAMES, BUILD_COST_MULT, TOLL_MULT, CARDS, LINES } from './board.js';

export const START_CASH = 1500;
export const SALARY = 300;
export const ISLAND_TURNS = 3;
export const ESCAPE_FEE = 100;
export const MAX_ROUNDS = 30;
const N = BOARD.length;

const round10 = (v) => Math.round(v / 10) * 10;
const fmt = (v) => `${v.toLocaleString('ko-KR')}만`;

export class GameError extends Error {}

export class Game {
  constructor(players, opts = {}) {
    this.rand = opts.rand || Math.random;
    this.maxRounds = opts.maxRounds || MAX_ROUNDS;
    this.players = players.map((p, idx) => ({
      id: p.id, name: p.name, color: p.color, isBot: !!p.isBot, idx,
      cash: START_CASH, pos: 0, alive: true, island: 0, travel: false,
      cards: [], laps: 0, doubles: 0,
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
    this.winner = null;
    this.winReason = null;
    this.version = 0;
    this.addLog(`게임 시작! ${this.cur().name}님의 차례입니다.`);
  }

  // ---------- 직렬화 (Supabase에 저장) ----------
  static SAVED = ['players', 'tiles', 'turn', 'round', 'phase', 'pending', 'extraTurn', 'lastDice', 'log', 'winner', 'winReason', 'version', 'maxRounds'];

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
    return g;
  }

  // ---------- 유틸 ----------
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
        else if (type === 'pass') { p.travel = false; this.phase = 'roll'; this.addLog(`${p.name}님이 세계여행을 포기했습니다.`); }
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
    const [d1, d2] = this.rollDice(parity);
    const dbl = d1 === d2;
    this.lastDice = [d1, d2];
    this.emit({ type: 'dice', pid: p.id, d: [d1, d2] });
    this.addLog(`${p.name}: 🎲 ${d1} + ${d2} = ${d1 + d2}${dbl ? ' (더블!)' : ''}`);

    if (p.island > 0) {
      if (dbl) {
        p.island = 0;
        this.extraTurn = false;
        this.addLog(`${p.name}님이 더블로 무인도를 탈출했습니다!`);
      } else {
        p.island--;
        if (p.island > 0) {
          this.addLog(`${p.name}님은 무인도에 갇혀 있습니다. (남은 ${p.island}턴)`);
          this.extraTurn = false;
          return this.endTurn();
        }
        this.addLog(`${p.name}님이 3턴을 버티고 무인도를 떠납니다.`);
        this.extraTurn = false;
      }
    } else if (dbl) {
      p.doubles++;
      if (p.doubles >= 3) {
        this.addLog(`${p.name}님이 더블 3연속! 무인도로 직행합니다.`);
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
      this.addLog(`${p.name}님이 무인도 탈출권을 사용했습니다.`);
    } else {
      if (p.cash < ESCAPE_FEE) throw new GameError('돈이 부족합니다.');
      p.cash -= ESCAPE_FEE;
      this.emit({ type: 'money', pid: p.id, delta: -ESCAPE_FEE });
      this.addLog(`${p.name}님이 ${fmt(ESCAPE_FEE)}을 내고 무인도를 탈출했습니다.`);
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
        p.cash += SALARY;
        this.emit({ type: 'money', pid: p.id, delta: SALARY });
        this.addLog(`${p.name}님이 출발지를 지나 월급 ${fmt(SALARY)}을 받았습니다.`);
      }
    }
    this.emit({ type: 'move', pid: p.id, path });
  }

  moveTo(p, target) { this.moveSteps(p, (target - p.pos + N) % N); }

  sendToIsland(p) {
    p.pos = 8;
    p.island = ISLAND_TURNS;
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
          this.addLog(`${p.name}님이 출발지에 도착! 내 도시 하나를 무료로 한 단계 건설할 수 있습니다.`);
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
      case 'island':
        this.addLog(`${p.name}님이 무인도에 표류했습니다! (${ISLAND_TURNS}턴)`);
        this.sendToIsland(p);
        return this.afterLanding();
      case 'festival': {
        const tiles = this.ownedBy(p.id).filter((j) => BOARD[j].type === 'city');
        if (tiles.length) {
          this.addLog(`${p.name}님이 축제 칸에 도착했습니다!`);
          return this.select(p, 'festival', tiles, '축제를 개최할 도시를 선택하세요 (통행료 2배)');
        }
        this.addLog(`${p.name}님은 축제를 열 도시가 없습니다.`);
        return this.afterLanding();
      }
      case 'travel':
        p.travel = true;
        this.addLog(`${p.name}님이 세계여행 티켓을 얻었습니다! 다음 턴에 원하는 곳으로 이동합니다.`);
        return this.afterLanding();
      case 'tax': {
        const tax = round10(this.ownedBy(p.id).reduce((s, j) => s + this.investment(j), 0) * 0.1);
        if (tax > 0) {
          this.addLog(`${p.name}님이 국세청에 세금 ${fmt(tax)}을 납부합니다.`);
          this.transfer(p, null, tax);
        } else this.addLog(`${p.name}님은 낼 세금이 없습니다.`);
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
        if (p.cash >= cost) options.push({ level: l, cost });
      }
    }
    if (!options.length) {
      if (!st.owner) this.addLog(`${p.name}님은 ${b.name}을(를) 살 돈이 부족합니다.`);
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
    if (level === 5) this.addLog(`🏛️ ${p.name}님이 ${BOARD[i].name}에 랜드마크를 세웠습니다! (인수 불가)`);
    else if (prev === 0 && BOARD[i].type === 'tourist') this.addLog(`${p.name}님이 관광지 ${BOARD[i].name}을(를) 구입했습니다.`);
    else this.addLog(`${p.name}님이 ${BOARD[i].name}에 ${LEVEL_NAMES[level]}까지 건설했습니다. (-${fmt(opt.cost)})`);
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
    this.addLog(`💥 ${p.name}님이 ${owner.name}님의 ${BOARD[i].name}을(를) ${fmt(pd.cost)}에 인수했습니다!`);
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
      this.addLog(`🎉 ${b.name}에서 축제가 열립니다! 통행료 2배!`);
    } else if (pd.kind === 'startBonus') {
      st.level++;
      this.emit({ type: 'build', pid: p.id, tile, level: st.level });
      this.addLog(`${p.name}님이 ${b.name}에 ${LEVEL_NAMES[st.level]}을(를) 무료로 건설했습니다.`);
    } else if (pd.kind === 'forcesell') {
      const owner = this.player(st.owner);
      const refund = round10(this.investment(tile) * 0.5);
      owner.cash += refund;
      this.emit({ type: 'money', pid: owner.id, delta: refund });
      st.owner = null; st.level = 0; st.festival = false;
      this.emit({ type: 'sold', tile });
      this.addLog(`${p.name}님이 ${owner.name}님의 ${b.name}을(를) 강제 매각시켰습니다! (${owner.name} +${fmt(refund)})`);
    }
    if (this.checkWin()) return;
    this.afterLanding();
  }

  doTravel(p, tile) {
    tile = Number(tile);
    if (!Number.isInteger(tile) || tile < 0 || tile >= N || tile === 24) throw new GameError('갈 수 없는 곳입니다.');
    p.travel = false;
    this.extraTurn = false;
    this.addLog(`✈️ ${p.name}님이 ${BOARD[tile].name}(으)로 여행을 떠납니다.`);
    this.moveTo(p, tile);
    this.land(p);
  }

  drawCard(p) {
    const total = CARDS.reduce((s, c) => s + c.w, 0);
    let r = this.rand() * total, card = CARDS[0];
    for (const c of CARDS) { r -= c.w; if (r < 0) { card = c; break; } }
    this.emit({ type: 'card', pid: p.id, card: { id: card.id, name: card.name, desc: card.desc } });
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
        this.addLog('매각시킬 상대 도시가 없습니다.');
        return this.afterLanding();
      }
      case 'typhoon': {
        const tiles = this.tiles.map((x, j) => j).filter((j) => this.tiles[j].owner && this.tiles[j].owner !== p.id && BOARD[j].type === 'city' && this.tiles[j].level >= 2 && this.tiles[j].level < 5);
        if (tiles.length) {
          const j = tiles[Math.floor(this.rand() * tiles.length)];
          this.tiles[j].level--;
          this.emit({ type: 'build', pid: this.tiles[j].owner, tile: j, level: this.tiles[j].level });
          this.addLog(`🌪️ 태풍이 ${BOARD[j].name}을(를) 덮쳐 건물이 한 단계 무너졌습니다!`);
        } else this.addLog('태풍이 바다로 빠져나갔습니다.');
        return this.afterLanding();
      }
    }
    return this.afterLanding();
  }

  // ---------- 돈 ----------
  payToll(p, owner, i) {
    let amt = this.toll(i);
    const b = BOARD[i];
    if (p.cards.includes('angel')) {
      p.cards.splice(p.cards.indexOf('angel'), 1);
      this.addLog(`😇 ${p.name}님이 천사 카드로 ${b.name} 통행료 ${fmt(amt)}을 면제받았습니다!`);
      return;
    }
    if (p.cards.includes('discount')) {
      p.cards.splice(p.cards.indexOf('discount'), 1);
      amt = round10(amt / 2);
      this.addLog(`🏷️ ${p.name}님이 할인 쿠폰을 사용했습니다.`);
    }
    this.addLog(`${p.name}님이 ${owner.name}님에게 ${b.name} 통행료 ${fmt(amt)}을 지불합니다.`);
    this.emit({ type: 'toll', pid: p.id, to: owner.id, tile: i, amount: amt });
    this.transfer(p, owner, amt);
  }

  transfer(from, to, amt) {
    if (from.cash < amt) this.liquidate(from, amt);
    if (from.cash < amt) {
      const paid = from.cash;
      if (to) { to.cash += paid; this.emit({ type: 'money', pid: to.id, delta: paid }); }
      this.bankrupt(from);
      return false;
    }
    from.cash -= amt;
    this.emit({ type: 'money', pid: from.id, delta: -amt });
    if (to) { to.cash += amt; this.emit({ type: 'money', pid: to.id, delta: amt }); }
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
      this.addLog(`${p.name}님이 돈이 부족해 ${BOARD[i].name}을(를) ${fmt(v)}에 매각했습니다.`);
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
    this.addLog(`💸 ${p.name}님이 파산했습니다!`);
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
      this.addLog(`${p.name}님 더블! 한 번 더!`);
      this.emit({ type: 'turn', pid: p.id });
      return;
    }
    p.doubles = 0;
    this.extraTurn = false;
    let next = this.turn;
    for (let k = 0; k < this.players.length; k++) {
      next = (next + 1) % this.players.length;
      if (this.players[next].alive) break;
    }
    if (next <= this.turn) this.round++;
    this.turn = next;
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
