import { BoardScene } from './scene.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (v) => `${Number(v).toLocaleString('ko-KR')}만`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

// ---------- 세션 ----------
let sid = store.get('dwt-sid');
if (!sid) { sid = 's' + Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('dwt-sid', sid); }
const socket = io({ auth: { sid } });

let META = null; // board, groups, levels, cards, tollMult
let room = null;
let G = null; // 최신 게임 상태 (애니메이션 완료 후 반영된 것)
let scene = null;
let parity = null;
let muted = store.get('dwt-muted') === '1';
let clockOffset = 0;
const queue = [];
let processing = false;

const CARD_ICONS = { angel: '😇', discount: '🏷️', escape: '🛟', bonus: '💰', donate: '💝', gostart: '🏁', goisland: '🏝️', gotravel: '✈️', festival: '🎉', back3: '↩️', forcesell: '🔨', typhoon: '🌪️' };
const EMOTES = ['😂', '😭', '😡', '👍', '🎉', '😱', '🙏', '😎'];

// ---------- 사운드 ----------
let actx = null;
function beep(freq = 440, dur = 0.08, type = 'sine', vol = 0.08) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch { /* ignore */ }
}
const sfx = {
  dice: () => { for (let k = 0; k < 6; k++) setTimeout(() => beep(200 + Math.random() * 300, 0.04, 'square', 0.04), k * 90); },
  step: () => beep(660, 0.05, 'triangle', 0.05),
  coin: () => { beep(988, 0.08, 'square', 0.04); setTimeout(() => beep(1319, 0.15, 'square', 0.04), 80); },
  pay: () => { beep(330, 0.12, 'sawtooth', 0.04); setTimeout(() => beep(220, 0.18, 'sawtooth', 0.04), 100); },
  build: () => [523, 659, 784].forEach((f, k) => setTimeout(() => beep(f, 0.1, 'triangle', 0.06), k * 70)),
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, k) => setTimeout(() => beep(f, 0.18, 'triangle', 0.07), k * 130)),
  turn: () => { beep(880, 0.08); setTimeout(() => beep(1175, 0.12), 90); },
};

// ---------- 화면 ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}
function emit(ev, data) {
  return new Promise((res) => socket.emit(ev, data, (r) => {
    if (r && !r.ok) toast(r.error);
    res(r || {});
  }));
}

// ---------- 로비 ----------
$('#nameInput').value = store.get('dwt-name') || '';
const getName = () => {
  const n = $('#nameInput').value.trim();
  if (!n) { toast('닉네임을 입력하세요'); $('#nameInput').focus(); return null; }
  store.set('dwt-name', n);
  return n;
};
$('#createBtn').onclick = () => { const name = getName(); if (name) emit('room:create', { name }); };
$('#joinBtn').onclick = () => {
  const name = getName(); const code = $('#codeInput').value.trim();
  if (name && code) emit('room:join', { name, code });
};
$('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinBtn').click(); });
$('#roomList').onclick = (e) => {
  const b = e.target.closest('[data-code]');
  if (!b) return;
  const name = getName();
  if (name) emit('room:join', { name, code: b.dataset.code });
};
$('#addBotBtn').onclick = () => emit('room:addBot');
$('#startBtn').onclick = () => emit('room:start');
$('#leaveBtn').onclick = async () => { await emit('room:leave'); room = null; history.replaceState(null, '', location.pathname); show('lobby'); };
$('#copyLink').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${room.code}`;
  try { await navigator.clipboard.writeText(url); toast('초대 링크를 복사했어요!'); } catch { toast(url); }
};
$('#waitPlayers').onclick = (e) => { const b = e.target.closest('[data-kick]'); if (b) emit('room:kick', { id: b.dataset.kick }); };

socket.on('rooms', (list) => {
  const ul = $('#roomList');
  ul.innerHTML = list.length
    ? list.map((r) => `<li><span><b>${esc(r.code)}</b> · ${esc(r.host || '')}의 방 (${r.count}/4)</span><button class="btn small blue" data-code="${esc(r.code)}">입장</button></li>`).join('')
    : '<li class="empty">아직 열린 방이 없어요</li>';
});

socket.on('room', (r) => {
  room = r;
  history.replaceState(null, '', `?room=${r.code}`);
  if (!r.started) {
    if (G) resetGame();
    show('waiting');
    $('#roomCode').textContent = r.code;
    const isHost = r.host === sid;
    $('#waitPlayers').innerHTML = r.players.map((p) => `<li><span class="dot" style="background:${p.color}"></span>${esc(p.name)}
      ${p.isBot ? '<span class="tag">BOT</span>' : ''}${p.id === r.host ? '<span class="tag">👑 방장</span>' : ''}${p.id === sid ? '<span class="tag">나</span>' : ''}
      ${!p.connected ? '<span class="tag">연결 끊김</span>' : ''}
      ${isHost && p.id !== sid ? `<button class="btn small kick" data-kick="${esc(p.id)}">내보내기</button>` : ''}</li>`).join('')
      + Array.from({ length: 4 - r.players.length }, () => '<li style="opacity:.45">빈 자리</li>').join('');
    $('#addBotBtn').disabled = !isHost || r.players.length >= 4;
    $('#startBtn').disabled = !isHost || r.players.length < 2;
    $('#waitHint').textContent = isHost ? (r.players.length < 2 ? '친구를 초대하거나 봇을 추가하세요 (2~4명)' : '준비되면 게임을 시작하세요!') : '방장이 게임을 시작하길 기다리는 중...';
  }
});
socket.on('kicked', () => { room = null; show('lobby'); toast('방에서 내보내졌습니다.'); history.replaceState(null, '', location.pathname); });
socket.on('reset', () => resetGame());
socket.on('connect', () => { /* 서버가 세션으로 자동 재접속 처리 */ });
socket.on('disconnect', () => toast('서버와 연결이 끊겼습니다. 재연결 중...'));

function resetGame() {
  G = null;
  queue.length = 0;
  closeModal();
  $('#log').innerHTML = '';
  if (scene) { scene.renderer.setAnimationLoop(null); scene.renderer.domElement.remove(); scene = null; }
}

// URL 초대 코드
const urlCode = new URLSearchParams(location.search).get('room');
if (urlCode) $('#codeInput').value = urlCode;
socket.on('connect', () => {
  setTimeout(() => {
    if (!room && urlCode && store.get('dwt-name')) emit('room:join', { name: store.get('dwt-name'), code: urlCode });
  }, 400);
});

// ---------- 게임 ----------
async function ensureScene() {
  if (!META) META = await (await fetch('/api/board')).json();
  if (!scene) {
    scene = new BoardScene($('#canvasWrap'), META.board);
    scene.onTileClick = onTileClick;
    scene.onTileHover = onTileHover;
  }
}

socket.on('game', (payload) => {
  queue.push(payload);
  pump();
});
socket.on('presence', (conn) => { if (G) { G.connected = conn; renderPlayers(); } });

async function pump() {
  if (processing) return;
  processing = true;
  try {
    while (queue.length) {
      const p = queue.shift();
      await processPayload(p, p.resync || queue.length > 2 || document.hidden);
    }
  } finally { processing = false; }
}

async function processPayload({ state, events }, fast) {
  show('game');
  await ensureScene();
  clockOffset = state.serverNow - Date.now();
  const prev = G;
  const players = prev ? prev.players : state.players;
  scene.syncPlayers(players, prev ? prev.current : state.current);
  if (!prev) { scene.updateTiles(state.tiles, state.players); $('#log').innerHTML = ''; state.log.forEach(addLog); }
  if (prev) {
    // 애니메이션 중에는 입력 막기
    renderActions(true, state);
    for (const e of events) {
      if (fast) { if (e.type === 'log') addLog(e.msg); continue; }
      await playEvent(e, state);
    }
  }
  G = state;
  scene.updateTiles(state.tiles, state.players);
  scene.syncPlayers(state.players, state.current);
  render();
  if (prev && prev.current !== state.current && state.current === sid && state.phase !== 'gameover') {
    sfx.turn();
    banner('내 차례!');
  }
}

const pname = (id, st = G) => { const p = (st || {}).players?.find((x) => x.id === id); return p ? p.name : '?'; };

async function playEvent(e, state) {
  switch (e.type) {
    case 'log': addLog(e.msg); break;
    case 'dice':
      sfx.dice();
      $('#turnText').innerHTML = `${esc(pname(e.pid, state))}님이 주사위를 굴립니다...`;
      await scene.rollDice(e.d[0], e.d[1]);
      floatAt({ x: innerWidth / 2, y: innerHeight * 0.4 }, `🎲 ${e.d[0] + e.d[1]}${e.d[0] === e.d[1] ? ' 더블!' : ''}`, 'big');
      if (e.d[0] === e.d[1]) banner('더블!');
      break;
    case 'move': {
      const tick = setInterval(sfx.step, 210);
      await scene.movePawn(e.pid, e.path);
      clearInterval(tick);
      break;
    }
    case 'jump': await scene.jumpPawn(e.pid, e.to); break;
    case 'money': {
      if (!e.delta) break;
      const pos = scene.pawnScreenPos(e.pid);
      if (pos) floatAt(pos, `${e.delta > 0 ? '+' : ''}${fmt(e.delta)}`, e.delta > 0 ? 'plus' : 'minus');
      if (e.delta > 0) sfx.coin();
      break;
    }
    case 'toll': sfx.pay(); await sleep(250); break;
    case 'card': await showCard(e.card); break;
    case 'build': sfx.build(); scene.updateTiles(state.tiles, state.players); if (e.level === 5) banner('랜드마크 건설!'); await sleep(300); break;
    case 'takeover': banner('인수!'); scene.updateTiles(state.tiles, state.players); sfx.build(); await sleep(400); break;
    case 'festival': banner('축제 개최!'); scene.updateTiles(state.tiles, state.players); sfx.fanfare(); break;
    case 'sold': scene.updateTiles(state.tiles, state.players); break;
    case 'bankrupt': banner(`${pname(e.pid, state)} 파산!`); sfx.pay(); await sleep(600); break;
    case 'gameover': {
      const w = state.players.find((p) => p.id === e.winner);
      sfx.fanfare();
      if (w) scene.celebrate(w.color);
      break;
    }
  }
}

async function showCard(card) {
  const el = $('#cardPop');
  el.innerHTML = `<div class="ic">${CARD_ICONS[card.id] || '🃏'}</div><h4>${esc(card.name)}</h4><p>${esc(card.desc)}</p>`;
  el.classList.remove('hidden');
  sfx.fanfare();
  await sleep(1600);
  el.classList.add('hidden');
}

function banner(text) {
  const b = document.createElement('div');
  b.className = 'banner'; b.textContent = text;
  $('#game').appendChild(b);
  setTimeout(() => b.remove(), 1700);
}
function floatAt(pos, text, cls = '') {
  if (!pos) return;
  const d = document.createElement('div');
  d.className = `float ${cls}`;
  d.textContent = text;
  d.style.left = pos.x + 'px'; d.style.top = pos.y + 'px';
  $('#fx').appendChild(d);
  setTimeout(() => d.remove(), 1700);
}
function addLog(msg) {
  const el = $('#log');
  const d = document.createElement('div');
  d.textContent = msg;
  el.appendChild(d);
  while (el.children.length > 120) el.firstChild.remove();
  el.scrollTop = el.scrollHeight;
}

// ---------- 렌더링 ----------
function render() {
  if (!G) return;
  renderPlayers();
  $('#roundInfo').textContent = `라운드 ${Math.min(G.round, G.maxRounds)} / ${G.maxRounds}`;
  renderActions(false, G);
}

function renderPlayers() {
  const conn = G.connected || {};
  $('#players').innerHTML = G.players.map((p) => {
    const cards = p.cards.map((c) => CARD_ICONS[c]).join('');
    const status = [p.island > 0 ? `🏝️${p.island}` : '', p.travel ? '✈️' : ''].join(' ');
    const owned = G.tiles.filter((t) => t.owner === p.id).length;
    return `<div class="pcard ${p.id === G.current && G.phase !== 'gameover' ? 'current' : ''} ${p.alive ? '' : 'dead'}" style="--c:${p.color}">
      <div class="name">${esc(p.name)}${p.id === sid ? '<span class="me">나</span>' : ''}${p.isBot ? '🤖' : ''}${conn[p.id] === false ? '<span class="off">연결끊김</span>' : ''}</div>
      <div class="cash">${p.alive ? fmt(p.cash) : '파산'}</div>
      <div class="sub"><span>총자산 ${fmt(p.assets)}</span><span>🏠${owned}</span><span>🔄${p.laps}바퀴</span></div>
      <div class="badges">${cards}${status}</div>
    </div>`;
  }).join('');
}

const LEVEL_ICON = ['', '🟫', '🏠', '🏢', '🏨', '🏛️'];

function estToll(i, level) {
  const b = META.board[i];
  if (b.type === 'tourist') return null;
  return Math.round(b.price * META.tollMult[level] / 10) * 10;
}

function renderActions(locked, st) {
  const box = $('#actions');
  const me = st.players.find((p) => p.id === sid);
  const cur = st.players.find((p) => p.id === st.current);
  const mine = st.current === sid && !locked && st.phase !== 'gameover';
  scene && scene.highlight(null);
  box.innerHTML = '';
  closeModal();
  if (st.phase === 'gameover') { showGameOver(st); $('#turnText').textContent = '게임 종료'; return; }
  if (locked) return;
  const tt = $('#turnText');
  const phaseText = { roll: '주사위를 굴릴 차례', travel: '세계여행 목적지 선택 중', build: '건설 고민 중', takeover: '인수 고민 중', select: '칸 선택 중' }[st.phase] || '';
  tt.innerHTML = mine ? `🎯 내 차례! <span class="sub">${phaseText}</span>` : `<span style="color:${cur.color}">●</span> ${esc(cur.name)}님의 차례 <span class="sub">${phaseText}...</span>`;
  if (!mine) {
    if (me && !me.alive) box.innerHTML = '<span class="hint">파산했습니다. 관전 중...</span>';
    return;
  }
  const pd = st.pending;
  if (st.phase === 'roll') {
    if (me.island > 0) {
      tt.innerHTML = `🏝️ 무인도 (남은 ${me.island}턴) <span class="sub">더블이 나오면 탈출!</span>`;
      if (me.cards.includes('escape')) box.append(button('🛟 탈출권 사용', 'gold', () => act({ type: 'escapeCard' })));
      box.append(button(`💸 ${fmt(100)} 내고 탈출`, '', () => act({ type: 'escape' }), me.cash < 100));
    }
    const par = document.createElement('div');
    par.className = 'parity';
    [[null, '일반'], ['odd', '홀'], ['even', '짝']].forEach(([v, label]) => {
      const b = document.createElement('button');
      b.textContent = label; b.className = parity === v ? 'on' : '';
      b.onclick = () => { parity = v; renderActions(false, G); };
      par.append(b);
    });
    box.append(par);
    const rb = button('🎲 주사위 굴리기', 'primary roll-btn', () => act({ type: 'roll', parity }));
    box.append(rb);
  } else if (st.phase === 'travel') {
    tt.innerHTML = '✈️ 세계여행! <span class="sub">보드에서 가고 싶은 칸을 클릭하세요</span>';
    scene.highlight(META.board.map((b, i) => i).filter((i) => i !== 24));
    box.append(button('여행 포기 (주사위 굴리기)', '', () => act({ type: 'pass' })));
  } else if (st.phase === 'build') {
    openBuildModal(st, pd);
  } else if (st.phase === 'takeover') {
    openTakeoverModal(st, pd);
  } else if (st.phase === 'select') {
    tt.innerHTML = `👆 ${esc(pd.prompt)} <span class="sub">보드에서 반짝이는 칸을 클릭하세요</span>`;
    scene.highlight(pd.tiles);
    const sel = document.createElement('select');
    sel.className = 'btn';
    sel.innerHTML = '<option value="">목록에서 선택…</option>' + pd.tiles.map((i) => `<option value="${i}">${esc(META.board[i].name)}</option>`).join('');
    sel.onchange = () => sel.value !== '' && act({ type: 'select', tile: Number(sel.value) });
    box.append(sel, button('건너뛰기', '', () => act({ type: 'pass' })));
  }
}

function button(text, cls, fn, disabled) {
  const b = document.createElement('button');
  b.className = `btn ${cls}`; b.innerHTML = text; b.disabled = !!disabled;
  b.onclick = fn;
  return b;
}

let acting = false;
async function act(a) {
  if (acting) return;
  acting = true;
  document.querySelectorAll('#actions button, #modal button').forEach((b) => { b.disabled = true; });
  await emit('game:action', a);
  acting = false;
  if (G) renderActions(processing, G); // 실패 시 버튼 복구
}

function tileTitle(i) {
  const b = META.board[i];
  const chip = b.groupColor ? `<span class="chip" style="background:${b.groupColor}"></span>` : '';
  return `${chip}${esc(b.name)}`;
}

function openBuildModal(st, pd) {
  const i = pd.tile, b = META.board[i];
  const isLand = pd.from === 0;
  let html = `<h3>${tileTitle(i)}</h3>`;
  if (b.type === 'tourist') html += `<p>관광지는 건물을 지을 수 없지만, 여러 곳을 가질수록 통행료가 올라갑니다.</p>`;
  else if (pd.from === 4) html += `<p>호텔까지 완성! 랜드마크를 세우면 <b>인수가 불가능</b>하고 통행료가 크게 오릅니다.</p>`;
  else html += `<p>${isLand ? '빈 땅입니다. 구입하고 건물을 함께 지을 수 있어요.' : `현재: ${META.levels[pd.from]}. 추가로 건설할 수 있습니다.`}</p>`;
  if (pd.hotelLocked) html += '<div class="note">🔒 호텔은 출발지를 한 바퀴 돈 뒤 지을 수 있어요.</div>';
  html += '<div class="opt-list">';
  for (const o of pd.options) {
    const names = [];
    for (let l = pd.from + 1; l <= o.level; l++) names.push(LEVEL_ICON[l] + ' ' + META.levels[l]);
    const toll = estToll(i, o.level);
    html += `<button class="opt" data-level="${o.level}"><span>${b.type === 'tourist' ? '🎡 관광지 구입' : names.join(' + ')}${toll ? `<span class="toll">예상 통행료 ${fmt(toll)}</span>` : ''}</span><span class="cost">-${fmt(o.cost)}</span></button>`;
  }
  html += `<button class="btn" data-pass="1">${isLand ? '구입 안 함' : '건설 안 함'}</button></div>`;
  openModal(html, (el) => {
    if (el.dataset.level) act({ type: 'build', level: Number(el.dataset.level) });
    else if (el.dataset.pass) act({ type: 'pass' });
  });
}

function openTakeoverModal(st, pd) {
  const i = pd.tile;
  const owner = st.players.find((p) => p.id === pd.owner);
  const html = `<h3>💥 ${tileTitle(i)} 인수</h3>
    <p><b style="color:${owner.color}">${esc(owner.name)}</b>님의 도시입니다. 건설 비용의 2배를 내고 빼앗을 수 있어요!<br/>현재 건물: ${META.levels[st.tiles[i].level]}</p>
    <div class="opt-list">
      <button class="opt" data-take="1"><span>인수하기</span><span class="cost">-${fmt(pd.cost)}</span></button>
      <button class="btn" data-pass="1">인수 안 함</button>
    </div>`;
  openModal(html, (el) => {
    if (el.dataset.take) act({ type: 'takeover' });
    else if (el.dataset.pass) act({ type: 'pass' });
  });
}

function openModal(html, onClick) {
  const m = $('#modal');
  $('#modalCard').innerHTML = html;
  m.classList.remove('hidden');
  $('#modalCard').onclick = (e) => { const el = e.target.closest('button'); if (el && !el.disabled) onClick(el); };
}
function closeModal() { $('#modal').classList.add('hidden'); }

function showGameOver(st) {
  const w = st.players.find((p) => p.id === st.winner);
  const ranked = [...st.players].sort((a, b) => (b.alive - a.alive) || (b.assets - a.assets));
  const html = `<div class="winner"><div class="trophy">🏆</div><h3 style="justify-content:center">${w ? esc(w.name) : '무승부'} 승리!</h3><p>${esc(st.winReason || '')}</p></div>
    <ul class="rank">${ranked.map((p, k) => `<li><span>${k + 1}. <span style="color:${p.color}">●</span> ${esc(p.name)}</span><span>${p.alive ? fmt(p.assets) : '파산'}</span></li>`).join('')}</ul>
    <div class="row">${room && room.host === sid ? '<button class="btn primary" data-rematch="1">🔁 다시 하기</button>' : '<span class="hint">방장이 다시 시작할 수 있어요</span>'}<button class="btn" data-exit="1">나가기</button></div>`;
  openModal(html, (el) => {
    if (el.dataset.rematch) emit('room:rematch');
    if (el.dataset.exit) $('#exitBtn').click();
  });
}

// ---------- 보드 상호작용 ----------
function onTileClick(i) {
  if (!G || processing) return;
  if (G.current === sid && G.phase === 'travel' && i !== 24) return act({ type: 'travel', tile: i });
  if (G.current === sid && G.phase === 'select' && G.pending.tiles.includes(i)) return act({ type: 'select', tile: i });
  const r = scene.tileScreenPos(i);
  showTooltip(i, r.x, r.y);
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => $('#tooltip').classList.add('hidden'), 2500);
}
let tipTimer;
function onTileHover(i, e) {
  if (i == null || !G) { $('#tooltip').classList.add('hidden'); return; }
  showTooltip(i, e.clientX + 14, e.clientY + 14);
}
function showTooltip(i, x, y) {
  const b = META.board[i], st = G.tiles[i];
  const owner = st.owner && G.players.find((p) => p.id === st.owner);
  let html = `<b>${esc(b.name)}</b>`;
  const desc = { start: '지나가면 월급 300만. 도착하면 내 도시 1단계 무료 건설', island: '3턴 동안 갇힘. 더블이면 탈출', festival: '내 도시 하나의 통행료 2배', travel: '다음 턴 원하는 칸으로 이동', card: '행운카드를 뽑습니다', tax: '부동산 가치의 10% 납부' }[b.type];
  if (desc) html += `<br/>${desc}`;
  if (b.price) {
    html += `<br/>가격: ${fmt(b.price)}`;
    html += owner ? `<br/>소유: <span style="color:${owner.color}">●</span> ${esc(owner.name)}<br/>건물: ${b.type === 'tourist' ? '관광지' : META.levels[st.level]}<br/>통행료: <b>${fmt(st.toll)}</b>${st.festival ? ' 🎉' : ''}` : '<br/>주인 없음';
    if (owner && b.type === 'city' && st.level < 5) html += `<br/>인수 비용: ${fmt(st.value * 2)}`;
  }
  const t = $('#tooltip');
  t.innerHTML = html;
  t.classList.remove('hidden');
  t.style.left = Math.min(x, innerWidth - 190) + 'px';
  t.style.top = Math.min(y, innerHeight - 150) + 'px';
}

// ---------- 타이머 ----------
setInterval(() => {
  const bar = $('#timer div');
  if (!G || !G.deadline || G.phase === 'gameover') { bar.style.transform = 'scaleX(0)'; return; }
  const left = G.deadline - (Date.now() + clockOffset);
  bar.style.transform = `scaleX(${Math.max(0, Math.min(1, left / 30000))})`;
}, 200);

// ---------- 채팅 / 이모티콘 ----------
$('#emotes').innerHTML = EMOTES.map((e) => `<button data-e="${e}">${e}</button>`).join('');
$('#emotes').onclick = (e) => { const b = e.target.closest('[data-e]'); if (b) socket.emit('emote', { e: b.dataset.e }); };
$('#chatForm').onsubmit = (e) => {
  e.preventDefault();
  const v = $('#chatInput').value.trim();
  if (v) socket.emit('chat', { text: v });
  $('#chatInput').value = '';
};
socket.on('chat', (m) => {
  const box = $('#chatBox');
  const d = document.createElement('div');
  d.innerHTML = `<b style="color:${m.color}">${esc(m.name)}</b>${esc(m.text)}`;
  box.appendChild(d);
  box.scrollTop = box.scrollHeight;
  bubble(m.id, m.text, true);
});
socket.on('emote', (m) => bubble(m.id, m.e, false));
function bubble(pid, text, isText) {
  if (!scene) return;
  const pos = scene.pawnScreenPos(pid);
  if (!pos) return;
  const d = document.createElement('div');
  d.className = `bubble ${isText ? 'text' : ''}`;
  d.textContent = text;
  d.style.left = pos.x + 'px'; d.style.top = (pos.y - 30) + 'px';
  $('#fx').appendChild(d);
  setTimeout(() => d.remove(), 2100);
}

// ---------- 상단 버튼 ----------
$('#muteBtn').textContent = muted ? '🔇' : '🔊';
$('#muteBtn').onclick = () => { muted = !muted; store.set('dwt-muted', muted ? '1' : '0'); $('#muteBtn').textContent = muted ? '🔇' : '🔊'; };
$('#camBtn').onclick = () => { if (scene) { scene.camera.position.set(0, 21, 19); scene.controls.target.set(0, 0, 0.5); } };
$('#logBtn').onclick = () => {
  const sp = $('#sidePanel');
  if (innerWidth <= 820) sp.classList.toggle('open'); else sp.classList.toggle('closed');
};
$('#exitBtn').onclick = async () => {
  if (G && G.phase !== 'gameover' && !confirm('게임에서 나가면 봇이 대신 플레이합니다. 나갈까요?')) return;
  await emit('room:leave');
  room = null; resetGame();
  history.replaceState(null, '', location.pathname);
  show('lobby');
};
