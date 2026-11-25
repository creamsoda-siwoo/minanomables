const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Game, GameError, BOARD } = require('./game');
const { botAction } = require('./bot');
const { GROUPS, LEVEL_NAMES, CARDS, TOLL_MULT } = require('./board');

const PORT = process.env.PORT || 3000;
const HUMAN_TIMEOUT = 30000; // 사람 플레이어 결정 제한 시간 (ms)
const COLORS = ['#ff4d6d', '#3d8bff', '#2ecc71', '#ffb020'];
const BOT_NAMES = ['로봇 루비', '로봇 코코', '로봇 토토', '로봇 미미'];

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three')));
app.get('/api/board', (req, res) => res.json({ board: BOARD, groups: GROUPS, levels: LEVEL_NAMES, cards: CARDS, tollMult: TOLL_MULT }));

const server = http.createServer(app);
const io = new Server(server);

/** @type {Map<string, any>} */
const rooms = new Map();
const sessionRoom = new Map(); // sessionId -> room code

const genCode = () => {
  let c;
  do { c = Math.random().toString(36).slice(2, 7).toUpperCase(); } while (rooms.has(c));
  return c;
};
const clean = (s, n = 12) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);

function lobbyView(room) {
  return {
    code: room.code,
    host: room.host,
    started: !!room.game,
    players: room.players.map((p) => ({ id: p.id, name: p.name, color: p.color, isBot: p.isBot, connected: p.connected })),
  };
}

function roomList() {
  return [...rooms.values()]
    .filter((r) => !r.game && r.players.length < 4)
    .map((r) => ({ code: r.code, count: r.players.length, host: (r.players.find((p) => p.id === r.host) || {}).name }));
}

function broadcastRoom(room) {
  io.to(room.code).emit('room', lobbyView(room));
  io.emit('rooms', roomList());
}

// 이벤트 애니메이션 예상 시간 (클라이언트 연출과 맞추기 위함)
function animDuration(events) {
  let ms = 0;
  for (const e of events) {
    if (e.type === 'dice') ms += 1300;
    else if (e.type === 'move') ms += 230 * e.path.length + 200;
    else if (e.type === 'jump') ms += 700;
    else if (e.type === 'card') ms += 1800;
    else if (e.type === 'takeover' || e.type === 'build') ms += 400;
    else if (e.type === 'gameover') ms += 500;
  }
  return ms;
}

function pushGame(room) {
  const g = room.game;
  const events = g.flush();
  const anim = animDuration(events);
  const cur = g.cur();
  const rp = room.players.find((p) => p.id === cur.id);
  const human = rp && !rp.isBot && rp.connected;
  room.deadline = g.phase === 'gameover' ? null : Date.now() + anim + (human ? HUMAN_TIMEOUT : 0);
  const state = g.publicState();
  state.deadline = human ? room.deadline : null;
  state.serverNow = Date.now();
  state.connected = Object.fromEntries(room.players.map((p) => [p.id, p.connected || p.isBot]));
  io.to(room.code).emit('game', { state, events });
  schedule(room, anim, human);
}

function schedule(room, anim, human) {
  clearTimeout(room.timer);
  const g = room.game;
  if (!g || g.phase === 'gameover') return;
  const version = g.version;
  const delay = anim + (human ? HUMAN_TIMEOUT : 650 + Math.random() * 500);
  room.timer = setTimeout(() => {
    if (!room.game || room.game.version !== version || g.phase === 'gameover') return;
    const p = g.cur();
    let a = botAction(g, p);
    try { g.act(p.id, a); } catch (e) {
      try { g.act(p.id, { type: g.phase === 'roll' ? 'roll' : 'pass' }); } catch (e2) { console.error('bot error', e2); return; }
    }
    if (human) g.addLog(`⏰ ${p.name}님 시간 초과 - 자동 진행`);
    pushGame(room);
  }, delay);
}

function joinRoom(socket, room, name) {
  const sid = socket.data.sid;
  let p = room.players.find((x) => x.id === sid);
  if (!p) {
    if (room.game) throw new Error('이미 시작된 게임입니다.');
    if (room.players.length >= 4) throw new Error('방이 가득 찼습니다. (최대 4명)');
    const used = new Set(room.players.map((x) => x.color));
    p = { id: sid, name: clean(name) || '플레이어', color: COLORS.find((c) => !used.has(c)), isBot: false, connected: true };
    room.players.push(p);
  }
  p.connected = true;
  p.socketId = socket.id;
  if (!room.host || !room.players.find((x) => x.id === room.host && !x.isBot)) room.host = sid;
  sessionRoom.set(sid, room.code);
  socket.join(room.code);
  socket.data.room = room.code;
  clearTimeout(room.cleanup);
  broadcastRoom(room);
  if (room.game) {
    const state = room.game.publicState();
    state.deadline = room.deadline; state.serverNow = Date.now();
    state.connected = Object.fromEntries(room.players.map((x) => [x.id, x.connected || x.isBot]));
    socket.emit('game', { state, events: [], resync: true });
  }
}

function leaveRoom(socket, explicit) {
  const code = socket.data.room;
  const room = code && rooms.get(code);
  if (!room) return;
  const sid = socket.data.sid;
  const p = room.players.find((x) => x.id === sid);
  socket.leave(code);
  socket.data.room = null;
  if (!p) return;
  if (!room.game) {
    if (explicit) {
      room.players = room.players.filter((x) => x.id !== sid);
      sessionRoom.delete(sid);
    } else p.connected = false;
  } else {
    p.connected = false;
    if (explicit) {
      sessionRoom.delete(sid);
      p.isBot = true;
      const gp = room.game.player(sid);
      if (gp) { gp.isBot = true; room.game.addLog(`${p.name}님이 나갔습니다. 봇이 대신 플레이합니다.`); }
    }
    if (room.game.cur().id === sid) pushGame(room); // 현재 차례면 빠르게 자동 진행
    else io.to(room.code).emit('presence', Object.fromEntries(room.players.map((x) => [x.id, x.connected || x.isBot])));
  }
  if (room.host === sid) {
    const nh = room.players.find((x) => !x.isBot && x.connected);
    if (nh) room.host = nh.id;
  }
  const humans = room.players.filter((x) => !x.isBot && x.connected);
  if (!humans.length) {
    clearTimeout(room.cleanup);
    const delay = room.players.some((x) => !x.isBot) && !explicit ? 10 * 60 * 1000 : 0;
    room.cleanup = setTimeout(() => {
      clearTimeout(room.timer);
      room.players.forEach((x) => sessionRoom.delete(x.id));
      rooms.delete(room.code);
      io.emit('rooms', roomList());
    }, delay);
  }
  broadcastRoom(room);
}

io.on('connection', (socket) => {
  const sid = clean(socket.handshake.auth && socket.handshake.auth.sid, 40) || socket.id;
  socket.data.sid = sid;
  socket.emit('rooms', roomList());

  const reply = (cb, fn) => {
    try { const r = fn(); cb && cb({ ok: true, ...(r || {}) }); } catch (e) {
      cb && cb({ ok: false, error: e.message });
    }
  };
  const myRoom = () => {
    const room = rooms.get(socket.data.room);
    if (!room) throw new Error('방에 있지 않습니다.');
    return room;
  };

  // 재접속 처리
  const prev = sessionRoom.get(sid);
  if (prev && rooms.has(prev)) {
    try { joinRoom(socket, rooms.get(prev)); } catch (e) { /* ignore */ }
  }

  socket.on('room:create', ({ name } = {}, cb) => reply(cb, () => {
    if (socket.data.room) leaveRoom(socket, true);
    const room = { code: genCode(), players: [], host: sid, game: null };
    rooms.set(room.code, room);
    joinRoom(socket, room, name);
    return { code: room.code };
  }));

  socket.on('room:join', ({ code, name } = {}, cb) => reply(cb, () => {
    const room = rooms.get(String(code || '').toUpperCase().trim());
    if (!room) throw new Error('방을 찾을 수 없습니다.');
    if (socket.data.room && socket.data.room !== room.code) leaveRoom(socket, true);
    joinRoom(socket, room, name);
    return { code: room.code };
  }));

  socket.on('room:leave', (_, cb) => reply(cb, () => leaveRoom(socket, true)));

  socket.on('room:addBot', (_, cb) => reply(cb, () => {
    const room = myRoom();
    if (room.host !== sid) throw new Error('방장만 봇을 추가할 수 있습니다.');
    if (room.game) throw new Error('이미 시작했습니다.');
    if (room.players.length >= 4) throw new Error('방이 가득 찼습니다.');
    const used = new Set(room.players.map((x) => x.color));
    const usedNames = new Set(room.players.map((x) => x.name));
    room.players.push({
      id: 'bot-' + Math.random().toString(36).slice(2, 8),
      name: BOT_NAMES.find((n) => !usedNames.has(n)) || '로봇',
      color: COLORS.find((c) => !used.has(c)), isBot: true, connected: true,
    });
    broadcastRoom(room);
  }));

  socket.on('room:kick', ({ id } = {}, cb) => reply(cb, () => {
    const room = myRoom();
    if (room.host !== sid || room.game) throw new Error('지금은 내보낼 수 없습니다.');
    const p = room.players.find((x) => x.id === id);
    if (!p || p.id === sid) throw new Error('대상이 없습니다.');
    room.players = room.players.filter((x) => x.id !== id);
    sessionRoom.delete(id);
    const s = p.socketId && io.sockets.sockets.get(p.socketId);
    if (s) { s.leave(room.code); s.data.room = null; s.emit('kicked'); }
    broadcastRoom(room);
  }));

  socket.on('room:start', (_, cb) => reply(cb, () => {
    const room = myRoom();
    if (room.host !== sid) throw new Error('방장만 시작할 수 있습니다.');
    if (room.game) throw new Error('이미 시작했습니다.');
    if (room.players.length < 2) throw new Error('2명 이상 필요합니다. 봇을 추가해 보세요!');
    // 순서 섞기
    const order = [...room.players].sort(() => Math.random() - 0.5);
    room.game = new Game(order);
    broadcastRoom(room);
    pushGame(room);
  }));

  socket.on('game:action', (a = {}, cb) => reply(cb, () => {
    const room = myRoom();
    if (!room.game) throw new Error('게임이 시작되지 않았습니다.');
    try { room.game.act(sid, a); } catch (e) {
      if (e instanceof GameError) throw e;
      console.error(e); throw new Error('처리 중 오류가 발생했습니다.');
    }
    pushGame(room);
  }));

  socket.on('room:rematch', (_, cb) => reply(cb, () => {
    const room = myRoom();
    if (room.host !== sid) throw new Error('방장만 다시 시작할 수 있습니다.');
    if (!room.game || room.game.phase !== 'gameover') throw new Error('게임이 끝나지 않았습니다.');
    clearTimeout(room.timer);
    room.game = null;
    room.players = room.players.filter((p) => p.isBot ? p.id.startsWith('bot-') : true);
    io.to(room.code).emit('reset');
    broadcastRoom(room);
  }));

  socket.on('chat', ({ text } = {}) => {
    const room = rooms.get(socket.data.room);
    if (!room) return;
    const p = room.players.find((x) => x.id === sid);
    const msg = clean(text, 120);
    if (p && msg) io.to(room.code).emit('chat', { id: sid, name: p.name, color: p.color, text: msg });
  });

  socket.on('emote', ({ e } = {}) => {
    const room = rooms.get(socket.data.room);
    const allowed = ['😂', '😭', '😡', '👍', '🎉', '😱', '🙏', '😎'];
    if (room && allowed.includes(e)) io.to(room.code).emit('emote', { id: sid, e });
  });

  socket.on('disconnect', () => leaveRoom(socket, false));
});

server.listen(PORT, () => console.log(`🎲 다이스 월드 투어 서버 실행 중: http://localhost:${PORT}`));
