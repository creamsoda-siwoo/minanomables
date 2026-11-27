// 서버 전용: 방 / 게임 상태 변경 로직 (Next.js Route Handler에서 호출)
// 쓰기는 game_rooms 전용 RPC(비밀값 검증)로만 하고, version 컬럼으로 낙관적 잠금을 겁니다.
import 'server-only';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { Game, GameError } from '../game/engine.js';
import { botAction } from '../game/bot.js';
import { animDuration } from '../game/timing.js';
import { CHAR_IDS } from '../game/characters.js';

export const HUMAN_TIMEOUT = 20000; // 사람 결정 제한 시간
export const AFK_TIMEOUT = 6000;    // 한 번 시간 초과된 플레이어는 짧게
const COLORS = ['#ff4d6d', '#3d8bff', '#2ecc71', '#ffb020'];
const BOT_NAMES = ['킹받는 봇', '눈치없는 봇', '멍때리는 봇', '현질하는 봇'];
const TABLE = 'game_rooms';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let _db;
function db() {
  if (!_db) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key || !process.env.GAME_SERVER_SECRET) {
      throw new HttpError(500, '서버 환경변수(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, GAME_SERVER_SECRET)가 설정되지 않았습니다.');
    }
    _db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return _db;
}

// 쓰기는 game_rooms 전용 RPC 함수로만 (GAME_SERVER_SECRET 검증)
async function rpc(fn, args) {
  const { data, error } = await db().rpc(fn, { p_secret: process.env.GAME_SERVER_SECRET, ...args });
  if (error) throw error;
  return data;
}

// 플레이어 공개 ID = 비밀 토큰의 해시 (클라이언트도 같은 방식으로 계산)
export function pidOf(token) {
  const t = String(token || '');
  if (t.length < 16 || t.length > 100) throw new HttpError(400, '잘못된 세션입니다.');
  return crypto.createHash('sha256').update('dwt:' + t).digest('hex').slice(0, 24);
}

const pickChar = (c) => (CHAR_IDS.includes(c) ? c : CHAR_IDS[0]);
const ROUND_OPTIONS = [10, 20, 30];
function cleanSettings(s = {}, name = '') {
  return {
    name: clean(s.name, 20) || `${clean(name) || '누군가'}의 방`,
    private: !!s.private,
    maxRounds: ROUND_OPTIONS.includes(Number(s.maxRounds)) ? Number(s.maxRounds) : 20,
  };
}

const clean = (s, n = 12) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
const genCode = () => Array.from(crypto.randomBytes(5), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

async function load(code) {
  const { data, error } = await db().from(TABLE).select('*').eq('code', String(code || '').toUpperCase()).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, '방을 찾을 수 없습니다.');
  return data;
}

// fn(room)이 patch 객체를 돌려주면 version 조건부로 저장. 충돌 시 재시도.
async function mutate(code, fn) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const room = await load(code);
    const patch = await fn(structuredClone(room));
    if (!patch) return room;
    const data = await rpc('dwt_update_room', { p_code: room.code, p_version: room.version, p_patch: patch });
    if (data && data.code) return data;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
  }
  throw new HttpError(409, '요청이 몰렸습니다. 다시 시도해 주세요.');
}

// 게임 엔진 실행 후 저장할 patch 생성 (이벤트, 제한시간, 봇 시각 포함)
function gamePatch(room, g) {
  const events = g.flush();
  const anim = animDuration(events);
  const now = Date.now();
  const cur = g.cur();
  const rp = room.players.find((p) => p.id === cur.id);
  const human = rp && !rp.isBot;
  const over = g.phase === 'gameover';
  if (g.phase === 'party') {
    // 다같이 미션: 모두에게 같은 제한시간 (미니게임 할 시간 넉넉히)
    return { game: g.toJSON(), events, status: 'playing', players: room.players, deadline: new Date(now + anim + HUMAN_TIMEOUT + 6000).toISOString(), bot_at: null };
  }
  return {
    game: g.toJSON(),
    events,
    status: over ? 'ended' : 'playing',
    players: room.players,
    deadline: over || !human ? null : new Date(now + anim + (rp.afk ? AFK_TIMEOUT : HUMAN_TIMEOUT)).toISOString(),
    bot_at: over || human ? null : new Date(now + anim + 350 + Math.random() * 300).toISOString(),
  };
}

// ---------- 로비 ----------
export async function createRoom(token, name, opts = {}) {
  const pid = pidOf(token);
  // 하루 이상 지난 방 정리
  await rpc('dwt_cleanup', {});
  for (let k = 0; k < 5; k++) {
    try {
      return await rpc('dwt_insert_room', {
        p_code: genCode(), p_host: pid,
        p_players: [{ id: pid, name: clean(name) || '플레이어', color: COLORS[0], char: pickChar(opts.char), isBot: false, ready: true }],
        p_settings: cleanSettings(opts.settings, name),
      });
    } catch (e) {
      if (e.code !== '23505') throw e; // 코드 중복이면 재시도
    }
  }
  throw new HttpError(500, '방을 만들지 못했습니다.');
}

const ops = {
  async join(room, pid, body) {
    if (room.players.some((p) => p.id === pid)) return null; // 이미 참가 (재접속)
    if (room.status !== 'lobby') throw new HttpError(409, '이미 시작된 게임입니다.');
    if (room.players.length >= 4) throw new HttpError(409, '방이 가득 찼습니다. (최대 4명)');
    const used = new Set(room.players.map((p) => p.color));
    room.players.push({ id: pid, name: clean(body.name) || '플레이어', color: COLORS.find((c) => !used.has(c)), char: pickChar(body.char), isBot: false, ready: false });
    return { players: room.players };
  },

  async leave(room, pid) {
    const me = room.players.find((p) => p.id === pid);
    if (!me) return null;
    if (room.status === 'lobby') {
      room.players = room.players.filter((p) => p.id !== pid);
      if (!room.players.some((p) => !p.isBot)) return { __delete: true };
      if (room.host === pid) {
        room.host = room.players.find((p) => !p.isBot).id;
        room.players.find((p) => p.id === room.host).ready = true;
      }
      return { players: room.players, host: room.host };
    }
    // 게임 중: 봇으로 전환
    me.isBot = true;
    me.left = true;
    if (room.host === pid) room.host = (room.players.find((p) => !p.isBot) || me).id;
    if (room.status === 'ended') return { players: room.players, host: room.host };
    const g = Game.fromJSON(room.game);
    const gp = g.player(pid);
    if (gp) { gp.isBot = true; g.addLog(`${me.name}님이 나갔습니다. 봇이 대신 플레이합니다.`); }
    return { ...gamePatch(room, g), host: room.host };
  },

  async addBot(room, pid) {
    if (room.host !== pid) throw new HttpError(403, '방장만 봇을 추가할 수 있습니다.');
    if (room.status !== 'lobby') throw new HttpError(409, '이미 시작했습니다.');
    if (room.players.length >= 4) throw new HttpError(409, '방이 가득 찼습니다.');
    const used = new Set(room.players.map((p) => p.color));
    const names = new Set(room.players.map((p) => p.name));
    room.players.push({
      id: 'bot-' + crypto.randomBytes(4).toString('hex'),
      name: BOT_NAMES.find((n) => !names.has(n)) || '봇',
      color: COLORS.find((c) => !used.has(c)), isBot: true, ready: true,
      char: CHAR_IDS[crypto.randomInt(CHAR_IDS.length)],
    });
    return { players: room.players };
  },

  async kick(room, pid, body) {
    if (room.host !== pid || room.status !== 'lobby') throw new HttpError(403, '지금은 내보낼 수 없습니다.');
    if (!body.id || body.id === pid || !room.players.some((p) => p.id === body.id)) throw new HttpError(400, '대상이 없습니다.');
    return { players: room.players.filter((p) => p.id !== body.id) };
  },

  async start(room, pid) {
    if (room.host !== pid) throw new HttpError(403, '방장만 시작할 수 있습니다.');
    if (room.status !== 'lobby') throw new HttpError(409, '이미 시작했습니다.');
    if (room.players.length < 2) throw new HttpError(400, '2명 이상 필요합니다. 봇을 추가해 보세요!');
    const notReady = room.players.filter((p) => !p.isBot && p.id !== room.host && !p.ready);
    if (notReady.length) throw new HttpError(400, `${notReady.map((p) => p.name).join(', ')}님이 아직 준비 안 함`);
    const order = [...room.players].sort(() => Math.random() - 0.5);
    return gamePatch(room, new Game(order, { maxRounds: (room.settings || {}).maxRounds || 20 }));
  },

  // 캐릭터 변경 (대기실)
  async setChar(room, pid, body) {
    if (room.status !== 'lobby') throw new HttpError(409, '게임 중에는 바꿀 수 없어요.');
    room.players.find((p) => p.id === pid).char = pickChar(body.char);
    return { players: room.players };
  },

  // 준비 완료 토글
  async ready(room, pid, body) {
    if (room.status !== 'lobby') return null;
    const me = room.players.find((p) => p.id === pid);
    me.ready = body.ready == null ? !me.ready : !!body.ready;
    return { players: room.players };
  },

  // 방 설정 변경 (방장)
  async settings(room, pid, body) {
    if (room.host !== pid || room.status !== 'lobby') throw new HttpError(403, '방장만 바꿀 수 있어요.');
    const host = room.players.find((p) => p.id === pid);
    return { settings: cleanSettings({ ...room.settings, ...body.settings }, host && host.name) };
  },

  async rematch(room, pid) {
    if (room.host !== pid) throw new HttpError(403, '방장만 다시 시작할 수 있습니다.');
    if (room.status !== 'ended') throw new HttpError(409, '게임이 끝나지 않았습니다.');
    return {
      status: 'lobby', game: null, events: [], deadline: null, bot_at: null,
      players: room.players.filter((p) => !p.left).map((p) => ({ ...p, afk: false, ready: p.isBot || p.id === room.host })),
    };
  },

  async action(room, pid, body) {
    if (room.status !== 'playing') throw new HttpError(409, '진행 중인 게임이 아닙니다.');
    const g = Game.fromJSON(room.game);
    const isParty = body.action && body.action.type === 'partyResult';
    if (!isParty && body.gameVersion != null && body.gameVersion !== g.version) throw new HttpError(409, '화면이 최신 상태가 아닙니다. 잠시 후 다시 시도하세요.');
    try { g.act(pid, body.action || {}); } catch (e) {
      if (e instanceof GameError) throw new HttpError(400, e.message);
      throw e;
    }
    const me = room.players.find((p) => p.id === pid);
    if (me) me.afk = false;
    return gamePatch(room, g);
  },

  // 봇 차례 / 시간 초과 진행. 방에 있는 아무 클라이언트나 호출할 수 있고, 서버가 조건을 검증합니다.
  async tick(room, _pid, body) {
    if (room.status !== 'playing') return null;
    const g = Game.fromJSON(room.game);
    if (body.gameVersion !== g.version) return null; // 이미 다른 누군가 진행함
    const now = Date.now();
    if (g.phase === 'party') {
      const due = Date.parse(room.deadline || 0);
      if (!due || now < due - 300) throw new HttpError(425, `아직 이릅니다:${Math.max(0, due - now)}`);
      g.forceFinishParty();
      g.addLog('⏰ 다같이 미션 시간 종료! 안 낸 사람은 F 처리');
      return gamePatch(room, g);
    }
    const cur = g.cur();
    const rp = room.players.find((p) => p.id === cur.id);
    const isBot = !rp || rp.isBot;
    const due = isBot ? Date.parse(room.bot_at || 0) : Date.parse(room.deadline || 0);
    if (!due || now < due - 300) throw new HttpError(425, `아직 이릅니다:${Math.max(0, due - now)}`);
    try { g.act(cur.id, botAction(g, cur)); } catch {
      g.act(cur.id, { type: g.phase === 'roll' ? 'roll' : 'pass' });
    }
    if (!isBot) {
      rp.afk = true;
      g.addLog(`⏰ ${cur.name}님 시간 초과 - 자동 진행`);
    }
    return gamePatch(room, g);
  },
};

export async function roomOp(code, op, token, body = {}) {
  const fn = ops[op];
  if (!fn) throw new HttpError(400, '알 수 없는 요청');
  const pid = pidOf(token);
  let deleted = false;
  let justEnded = false;
  const room = await mutate(code, async (r) => {
    if (op !== 'join' && op !== 'tick' && !r.players.some((p) => p.id === pid)) throw new HttpError(403, '이 방의 참가자가 아닙니다.');
    const patch = await fn(r, pid, body);
    justEnded = !!(patch && patch.status === 'ended' && r.status !== 'ended');
    if (patch && patch.__delete) {
      await rpc('dwt_delete_room', { p_code: r.code, p_version: r.version });
      deleted = true;
      return null;
    }
    return patch;
  });
  if (!deleted && justEnded && room && room.status === 'ended') {
    await recordHallOfFame(room).catch((e) => console.error('hall of fame', e));
  }
  return deleted ? null : room;
}

// 명예의 전당 기록 (사람 플레이어만, 중간에 나간 사람 제외)
async function recordHallOfFame(room) {
  const g = Game.fromJSON(room.game);
  const entries = g.players
    .filter((p) => { const rp = room.players.find((x) => x.id === p.id); return rp && !rp.left && !p.id.startsWith('bot-'); })
    .map((p) => ({ id: p.id, name: p.name, char: p.char, win: p.id === g.winner, assets: g.assets(p) }));
  if (entries.length) await rpc('dwt_record_game', { p_entries: entries });
}
