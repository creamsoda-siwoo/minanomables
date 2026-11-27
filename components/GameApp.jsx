'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/client/supabase';
import { getSession, store } from '@/lib/client/session';
import GameView from './GameView';
import { bgm } from '@/lib/client/bgm';
import { CHARACTERS, charOf } from '@/lib/game/characters';

const TABLE = 'game_rooms';

export default function GameApp() {
  const [session, setSession] = useState(null);
  const [room, setRoom] = useState(null);
  const [toast, setToast] = useState(null);
  const [configError, setConfigError] = useState(null);
  const [spectating, setSpectating] = useState(false);
  const spectRef = useRef(false);
  const roomRef = useRef(null);
  const watchRef = useRef(null);
  const listeners = useRef(new Set());
  const toastTimer = useRef();

  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // 새 방 상태 반영 (API 응답 / Realtime / 폴링 어디서 오든 version으로 중복 제거)
  const applyRow = useCallback((row) => {
    if (!row) { roomRef.current = null; setRoom(null); return; }
    const cur = roomRef.current;
    if (cur && cur.code === row.code && row.version <= cur.version) return;
    const r = { ...row, _recvAt: Date.now() };
    roomRef.current = r;
    setRoom(r);
    listeners.current.forEach((fn) => fn(r));
  }, []);

  const leaveToLobby = useCallback((msg) => {
    spectRef.current = false;
    setSpectating(false);
    roomRef.current = null;
    setRoom(null);
    store.set('dwt-room', '');
    window.history.replaceState(null, '', window.location.pathname);
    if (msg) showToast(msg);
  }, [showToast]);

  const api = useCallback(async (op, body = {}, opts = {}) => {
    const s = getSession();
    const code = body.code || roomRef.current?.code;
    const url = op === 'create' ? '/api/rooms' : `/api/rooms/${encodeURIComponent(code)}`;
    let res;
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, op, token: s.token }) });
      res = await r.json();
      res.status = r.status;
    } catch {
      res = { ok: false, error: '서버에 연결할 수 없습니다.' };
    }
    if (!res.ok && !opts.silent) showToast(res.error);
    if (res.ok && res.room) applyRow(res.room);
    return res;
  }, [applyRow, showToast]);

  // 시작: 세션 준비 + 이전 방 / 초대 링크 복구
  useEffect(() => {
    try { supabase(); } catch (e) { setConfigError(e.message); return; }
    const s = getSession();
    setSession(s);
    const urlCode = new URLSearchParams(window.location.search).get('room');
    const watchCode = new URLSearchParams(window.location.search).get('watch');
    const saved = store.get('dwt-room');
    const name = store.get('dwt-name');
    (async () => {
      if (watchCode) { await watchRef.current(watchCode); return; }
      if (urlCode && name) { await api('join', { code: urlCode.toUpperCase(), name, char: store.get('dwt-char') || 'chick' }, { silent: true }); return; }
      if (saved) {
        const { data } = await supabase().from(TABLE).select('*').eq('code', saved).maybeSingle();
        if (data && data.players.some((p) => p.id === s.pid)) applyRow(data);
      }
    })();
  }, [api, applyRow]);

  const code = room?.code;
  // 방 Realtime 구독 + 폴링 백업
  useEffect(() => {
    if (!code) return;
    if (!spectRef.current) {
      store.set('dwt-room', code);
      window.history.replaceState(null, '', `?room=${code}`);
    } else window.history.replaceState(null, '', `?watch=${code}`);
    const sb = supabase();
    const ch = sb.channel(`rows:${code}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: `code=eq.${code}` }, (payload) => {
        if (payload.eventType === 'DELETE') leaveToLobby('방이 사라졌습니다.');
        else applyRow(payload.new);
      })
      .subscribe();
    const iv = setInterval(async () => {
      const { data, error } = await sb.from(TABLE).select('version').eq('code', code).maybeSingle();
      if (error) return;
      if (!data) return leaveToLobby('방이 사라졌습니다.');
      if (roomRef.current && data.version > roomRef.current.version) {
        const full = await sb.from(TABLE).select('*').eq('code', code).maybeSingle();
        if (full.data) applyRow(full.data);
      }
    }, 4000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [code, applyRow, leaveToLobby]);

  // 내보내졌는지 확인
  useEffect(() => {
    if (!room || !session) return;
    if (spectating) {
      if (room.status === 'lobby') leaveToLobby('게임이 끝나서 관전을 마쳤어요');
      return;
    }
    if (!room.players.some((p) => p.id === session.pid)) leaveToLobby('방에서 나왔습니다.');
  }, [room, session, leaveToLobby, spectating]);

  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn); }, []);

  // 관전: 플레이어로 참가하지 않고 게임 화면만 실시간으로 구독
  const watch = useCallback(async (c) => {
    const { data } = await supabase().from(TABLE).select('*').eq('code', String(c).toUpperCase()).maybeSingle();
    if (!data) return showToast('방을 찾을 수 없어요.');
    if (data.status === 'lobby') return showToast('아직 시작 안 한 방이에요. 입장해서 같이 하세요!');
    spectRef.current = true;
    setSpectating(true);
    roomRef.current = null;
    applyRow(data);
  }, [applyRow, showToast]);

  watchRef.current = watch;

  // 배경음악: 화면에 따라 곡 전환
  const [bgmOn, setBgmOn] = useState(true);
  useEffect(() => { const off = bgm.subscribe(setBgmOn); bgm.init(); return off; }, []);
  useEffect(() => { bgm.play(room && room.status !== 'lobby' ? 'game' : 'lobby'); }, [room?.status, room]);

  if (configError) {
    return (
      <div className="screen" id="lobby"><div className="setup-error">
        <h2>⚙️ Supabase 설정이 필요합니다</h2>
        <p>{configError}</p>
        <p><code>.env.example</code>을 <code>.env.local</code>로 복사하고 값을 채운 뒤 서버를 다시 시작하세요.</p>
      </div></div>
    );
  }

  let screen;
  if (!room || !session) screen = <Lobby api={api} showToast={showToast} onWatch={watch} />;
  else if (spectating) screen = <GameView key={'w' + room.code + room.created_at} spectator room={room} me={session.pid} api={api} subscribe={subscribe} onExit={() => leaveToLobby()} />;
  else if (room.status === 'lobby') screen = <Waiting room={room} me={session.pid} api={api} onLeave={() => leaveToLobby()} showToast={showToast} />;
  else screen = <GameView key={room.code + room.created_at} room={room} me={session.pid} api={api} subscribe={subscribe} onExit={() => leaveToLobby()} />;

  return (
    <>
      {screen}
      {toast && <div className="toast">{toast}</div>}
      {(!room || room.status === 'lobby') && <button className="bgm-btn" title="배경음악" onClick={() => bgm.toggle()}>{bgmOn ? '🎵' : '🔇'}</button>}
    </>
  );
}

// ---------------- 공용: 3D 무대 / 캐릭터 고르기 / 채팅 ----------------
function Stage({ lineup, className = '' }) {
  const ref = useRef(null);
  const sceneRef = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let dead = false;
    import('@/lib/three/LobbyScene').then(({ LobbyScene }) => {
      if (dead || !ref.current) return;
      sceneRef.current = new LobbyScene(ref.current);
      setReady(true);
    });
    return () => { dead = true; sceneRef.current?.dispose(); sceneRef.current = null; };
  }, []);
  useEffect(() => { if (ready) sceneRef.current.setLineup(lineup); }, [ready, lineup]);
  return <div className={`stage ${className}`} ref={ref} />;
}

function CharPicker({ value, onChange }) {
  return (
    <div className="char-grid">
      {CHARACTERS.map((c) => (
        <button key={c.id} className={`char-btn ${value === c.id ? 'on' : ''}`} onClick={() => onChange(c.id)} title={c.desc}>
          <span className="emo">{c.emoji}</span><span>{c.name}</span>
        </button>
      ))}
    </div>
  );
}

function ChatBox({ messages, onSend, placeholder = '아무말 대잔치...' }) {
  const [text, setText] = useState('');
  return (
    <div className="lchat">
      <div className="lchat-log" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>
        {messages.length === 0 && <div className="hint">조용하네요... 첫 마디를 던져보세요</div>}
        {messages.map((m, k) => <div key={k}><b style={{ color: m.color }}>{m.emoji} {m.name}</b> {m.text}</div>)}
      </div>
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t) onSend(t); setText(''); }}>
        <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoComplete="off" />
        <button className="btn small">전송</button>
      </form>
    </div>
  );
}

// 채널: 접속자(presence) + 채팅(broadcast)
function useChannel(name, me, meta) {
  const [online, setOnline] = useState([]);
  const [messages, setMessages] = useState([]);
  const chRef = useRef(null);
  const metaRef = useRef(meta);
  metaRef.current = meta;
  useEffect(() => {
    if (!name || !me) return;
    const sb = supabase();
    const ch = sb.channel(name, { config: { presence: { key: me }, broadcast: { self: true } } });
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState();
      setOnline(Object.entries(st).map(([id, arr]) => ({ id, ...(arr[0] || {}) })));
    })
      .on('broadcast', { event: 'chat' }, ({ payload }) => {
        const m = { name: String(payload.name).slice(0, 12), color: String(payload.color).slice(0, 9), emoji: String(payload.emoji || '').slice(0, 4), text: String(payload.text).slice(0, 120) };
        setMessages((l) => [...l.slice(-60), m]);
      })
      .subscribe(async (s) => { if (s === 'SUBSCRIBED') await ch.track(metaRef.current); });
    chRef.current = ch;
    return () => { sb.removeChannel(ch); chRef.current = null; };
  }, [name, me]);
  // 프로필이 바뀌면 presence 갱신
  const metaKey = JSON.stringify(meta);
  useEffect(() => { chRef.current?.track(metaRef.current).catch(() => {}); }, [metaKey]);
  const send = (text) => chRef.current?.send({ type: 'broadcast', event: 'chat', payload: { ...metaRef.current, text } });
  return { online, messages, send };
}

// ---------------- 로비 ----------------
function Lobby({ api, showToast, onWatch }) {
  const [name, setName] = useState('');
  const [char, setChar] = useState('chick');
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState([]);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [me, setMe] = useState(null);

  useEffect(() => {
    setName(store.get('dwt-name') || '');
    setChar(store.get('dwt-char') || CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id);
    setMe(getSession().pid);
    const urlCode = new URLSearchParams(window.location.search).get('room');
    if (urlCode) setCode(urlCode.toUpperCase());
    const sb = supabase();
    const load = async () => {
      const since = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
      const { data } = await sb.from(TABLE).select('code,host,players,settings,status,updated_at').in('status', ['lobby', 'playing']).gt('updated_at', since).order('updated_at', { ascending: false }).limit(30);
      setRooms((data || []).filter((r) => !(r.settings && r.settings.private)));
    };
    load();
    let t;
    const ch = sb.channel('lobby-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, () => { clearTimeout(t); t = setTimeout(load, 400); })
      .subscribe();
    const iv = setInterval(load, 10000);
    return () => { sb.removeChannel(ch); clearInterval(iv); clearTimeout(t); };
  }, []);

  const pickChar = (c) => { setChar(c); store.set('dwt-char', c); };
  const info = charOf(char);
  const { online, messages, send } = useChannel('lobby', me, { name: name.trim() || '익명', emoji: info.emoji, color: '#ff4d6d' });

  const needName = () => {
    const n = name.trim();
    if (!n) { showToast('닉네임부터 지어주세요'); return null; }
    store.set('dwt-name', n);
    return n;
  };
  const run = async (fn) => { if (busy) return; setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const join = (c) => run(async () => { const n = needName(); if (n && c) await api('join', { code: c.trim().toUpperCase(), name: n, char }); });
  const create = (settings) => run(async () => { const n = needName(); if (n) { await api('create', { name: n, char, settings }); setCreating(false); } });
  const quick = () => run(async () => {
    const n = needName();
    if (!n) return;
    const open = rooms.filter((r) => r.status === 'lobby' && r.players.length < 4).sort((a, b) => b.players.length - a.players.length);
    for (const r of open) {
      const res = await api('join', { code: r.code, name: n, char }, { silent: true });
      if (res.ok) return;
    }
    showToast('빈 방이 없어서 새로 팠어요!');
    await api('create', { name: n, char, settings: { maxRounds: 20 } });
  });

  const waitingRooms = rooms.filter((r) => r.status === 'lobby');
  const playing = rooms.filter((r) => r.status === 'playing');

  return (
    <section id="lobby" className="screen lobby2">
      <div className="lobby-grid">
        <div className="lobby-card profile">
          <h1 className="logo">킹받는 주사위 월드<small>KINGBAT DICE WORLD · 병맛 3D 실시간 보드게임</small></h1>
          <Stage lineup={[{ id: 'me', char, color: '#ff4d6d', name: name.trim() || info.name, me: true }]} />
          <div className="char-caption"><b>{info.emoji} {info.name}</b> — {info.desc}<br /><span className="skill">⭐ 능력: {info.skill}</span></div>
          <CharPicker value={char} onChange={pickChar} />
          <label className="field">닉네임<input value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="닉네임 (예: 주사위장인)" /></label>
        </div>

        <div className="lobby-card rooms">
          <div className="online-badge"><span className="dot-live" /> 지금 로비 {online.length}명 · 게임 중인 방 {playing.length}개</div>
          <button className="btn primary big" disabled={busy} onClick={quick}>⚡ 빠른 매칭</button>
          <div className="row">
            <button className="btn blue" disabled={busy} onClick={() => setCreating(true)}>🏠 방 파기</button>
          </div>
          <div className="join-row">
            <input value={code} maxLength={5} placeholder="방 코드 (비공개 방)" onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && join(code)} />
            <button className="btn" disabled={busy} onClick={() => join(code)}>입장</button>
          </div>
          <h3>열려 있는 방 <span className="count">{waitingRooms.length}</span></h3>
          <ul className="room-list">
            {waitingRooms.length === 0 && <li className="empty">아직 열린 방이 없어요... 직접 파세요</li>}
            {waitingRooms.map((r) => {
              const host = r.players.find((p) => p.id === r.host);
              const full = r.players.length >= 4;
              return (
                <li key={r.code}>
                  <div className="room-info">
                    <b>{(r.settings && r.settings.name) || `${host ? host.name : ''}의 방`}</b>
                    <span className="sub">{r.players.map((p) => charOf(p.char).emoji).join('')} · {r.players.length}/4 · {(r.settings && r.settings.maxRounds) || 20}라운드</span>
                  </div>
                  <button className="btn small blue" disabled={busy || full} onClick={() => join(r.code)}>{full ? '꽉 참' : '입장'}</button>
                </li>
              );
            })}
          </ul>
          {playing.length > 0 && (
            <>
              <h3>게임 중 <span className="count">{playing.length}</span></h3>
              <ul className="room-list dim">
                {playing.slice(0, 5).map((r) => (
                  <li key={r.code}><div className="room-info"><b>{(r.settings && r.settings.name) || r.code}</b><span className="sub">{r.players.map((p) => charOf(p.char).emoji).join('')} 열심히 싸우는 중</span></div><button className="btn small" onClick={() => { const n = name.trim(); if (n) store.set('dwt-name', n); onWatch(r.code); }}>👀 관전</button></li>
                ))}
              </ul>
            </>
          )}
          <Rules />
        </div>

        <div className="lobby-card chatcard">
          <HallOfFame me={me} />
          <h3>🗣️ 로비 채팅</h3>
          <div className="online-list">{online.slice(0, 20).map((u) => <span key={u.id} className="chip-user">{u.emoji} {u.name}</span>)}</div>
          <ChatBox messages={messages} onSend={send} />
        </div>
      </div>
      {creating && <CreateModal onClose={() => setCreating(false)} onCreate={create} busy={busy} defaultName={`${name.trim() || '누군가'}의 방`} />}
    </section>
  );
}

function HallOfFame({ me }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase().from('hall_of_fame').select('player_id,name,char,wins,games,best_assets').order('wins', { ascending: false }).order('best_assets', { ascending: false }).limit(10);
      setRows(data || []);
    };
    load();
    const iv = setInterval(load, 30000);
    return () => clearInterval(iv);
  }, []);
  return (
    <div className="hof">
      <h3>🏆 명예의 전당</h3>
      {rows && rows.length === 0 && <div className="hint">아직 기록이 없어요. 첫 우승자가 되어보세요!</div>}
      {rows && rows.length > 0 && (
        <ol className="hof-list">
          {rows.map((r, k) => (
            <li key={r.player_id} className={r.player_id === me ? 'me' : ''}>
              <span className="rk">{['🥇', '🥈', '🥉'][k] || k + 1}</span>
              <span className="nm">{charOf(r.char).emoji} {r.name}</span>
              <span className="st">{r.wins}승 / {r.games}판<br /><small>최고 {Number(r.best_assets).toLocaleString('ko-KR')}만</small></span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function CreateModal({ onClose, onCreate, busy, defaultName }) {
  const [roomName, setRoomName] = useState(defaultName);
  const [priv, setPriv] = useState(false);
  const [rounds, setRounds] = useState(20);
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card">
        <h3>🏠 방 파기</h3>
        <label className="field">방 이름<input value={roomName} maxLength={20} onChange={(e) => setRoomName(e.target.value)} /></label>
        <div className="field">판 길이
          <div className="seg">
            {[[10, '⚡ 짧게 (10R)'], [20, '🍜 보통 (20R)'], [30, '🐢 길게 (30R)']].map(([v, l]) => (
              <button key={v} className={rounds === v ? 'on' : ''} onClick={() => setRounds(v)}>{l}</button>
            ))}
          </div>
        </div>
        <label className="toggle"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> 🔒 비공개 방 (목록에 안 보이고 코드로만 입장)</label>
        <div className="row">
          <button className="btn" onClick={onClose}>취소</button>
          <button className="btn primary" disabled={busy} onClick={() => onCreate({ name: roomName, private: priv, maxRounds: rounds })}>만들기</button>
        </div>
      </div>
    </div>
  );
}

function Rules() {
  return (
    <details className="rules">
      <summary>📖 게임 규칙</summary>
      <ul>
        <li>🎲 주사위 두 개 굴려서 이동. <b>더블</b>이면 한 번 더! 근데 3연속 더블은 너무 흥분해서 <b>배탈 → 화장실 감금</b></li>
        <li>🏠 땅에 도착하면 <b>땅 → 별장 → 빌딩 → 호텔</b>을 한 방에 올릴 수 있음 (호텔은 한 바퀴 돌고 와야 함)</li>
        <li>🏛️ 호텔까지 지은 땅에 또 오면 <b>랜드마크</b> 플렉스 (강탈 불가, 통행료 떡상)</li>
        <li>😈 남의 땅에서 통행료 삥 뜯긴 뒤 <b>2배 가격으로 강탈</b> 가능. 우정 파괴 주의</li>
        <li>🚽 화장실 감금: 3턴 갇힘 (더블·열쇠공·비상 휴지로 탈출) / 🌀 순간이동: 다음 턴 아무 데나 / 🪩 파티각: 내 땅 통행료 2배</li>
        <li>🤪 아무말 카드: 엄마 카드, 건물주 갑질, 중2병 강림, 셀프 생일파티 등 / 💸 통장털림: 부동산 10% 증발</li>
        <li>🏆 승리: 전원 파산 · <b>트리플 독점</b>(색깔 세트 3개) · <b>라인 독점</b>(한 줄 전부) · <b>관광지 독점</b>(4곳) · 정해진 라운드 후 부자 1등</li>
        <li>🎯 굴리기 전에 <b>홀/짝</b>을 고르면 그 쪽이 잘 나옴 (기분 탓 아님)</li>
        <li>🎮 돌발 미션 칸·미션 카드: 미니게임! / 🎉 4라운드마다 <b>다같이 미션</b> (1등 +200만, 꼴찌 벌금)</li>
        <li>💰 벌금·세금은 <b>잭팟</b>에 쌓이고, <b>파티각</b> 칸에 도착하면 싹 가져감 / 🎭 캐릭터마다 <b>특수 능력</b>이 있음</li>
      </ul>
    </details>
  );
}

// ---------------- 대기실 ----------------
function Waiting({ room, me, api, onLeave, showToast }) {
  const isHost = room.host === me;
  const n = room.players.length;
  const st = room.settings || {};
  const mine = room.players.find((p) => p.id === me) || {};
  const notReady = room.players.filter((p) => !p.isBot && p.id !== room.host && !p.ready);
  const { online, messages, send } = useChannel(`wait:${room.code}`, me, { name: mine.name || '?', emoji: charOf(mine.char).emoji, color: mine.color || '#333' });
  const onlineIds = new Set(online.map((u) => u.id));

  const lineup = room.players.map((p) => ({ id: p.id, char: p.char, color: p.color, name: p.name, ready: p.isBot || p.id === room.host || p.ready, me: p.id === me }));

  const copy = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    try { await navigator.clipboard.writeText(url); showToast('초대 링크를 복사했어요!'); } catch { showToast(url); }
  };
  const changeChar = (c) => { store.set('dwt-char', c); api('setChar', { char: c }); };
  const setSettings = (patch) => api('settings', { settings: { ...st, ...patch } });

  return (
    <section id="waiting" className="screen lobby2">
      <div className="lobby-grid wait">
        <div className="lobby-card">
          <h2>{st.name || '대기실'} {st.private && <span className="tag">🔒 비공개</span>}</h2>
          <div className="code-box">방 코드 <b>{room.code}</b> <button className="btn small" onClick={copy}>🔗 초대 링크 복사</button></div>
          <Stage lineup={lineup} className="wide" />
          <ul className="wait-players">
            {room.players.map((p) => (
              <li key={p.id}>
                <span className="dot" style={{ background: p.color }} />{charOf(p.char).emoji} {p.name}
                {p.isBot && <span className="tag">BOT</span>}
                {p.id === room.host && <span className="tag">👑 방장</span>}
                {p.id === me && <span className="tag">나</span>}
                {!p.isBot && p.id !== room.host && <span className={`tag ${p.ready ? 'ok' : ''}`}>{p.ready ? '✅ 준비 완료' : '⌛ 준비 중'}</span>}
                {!p.isBot && !onlineIds.has(p.id) && <span className="tag warn">연결 끊김?</span>}
                {isHost && p.id !== me && <button className="btn small kick" onClick={() => api('kick', { id: p.id })}>내보내기</button>}
              </li>
            ))}
            {Array.from({ length: 4 - n }, (_, k) => <li key={'e' + k} style={{ opacity: 0.45 }}>빈 자리</li>)}
          </ul>
          <div className="row">
            {isHost ? (
              <>
                <button className="btn" disabled={n >= 4} onClick={() => api('addBot')}>🤖 봇 추가</button>
                <button className="btn primary" disabled={n < 2 || notReady.length > 0} onClick={() => api('start')}>▶ 게임 시작</button>
              </>
            ) : (
              <button className={`btn ${mine.ready ? '' : 'primary'} big`} onClick={() => api('ready', { ready: !mine.ready })}>{mine.ready ? '😅 준비 취소' : '✅ 준비 완료!'}</button>
            )}
          </div>
          <p className="hint">
            {isHost
              ? (n < 2 ? '친구를 부르거나 봇이라도 넣으세요 (2~4명)' : notReady.length ? `${notReady.map((p) => p.name).join(', ')}님 준비 기다리는 중...` : '다 모였다! 시작 ㄱㄱ (우정 파괴 주의)')
              : (mine.ready ? '방장이 시작 버튼 누르길 기다리는 중... (방장 뭐함?)' : '준비 완료를 눌러주세요!')}
          </p>
          <button className="btn ghost" onClick={async () => { await api('leave'); onLeave(); }}>나가기</button>
        </div>

        <div className="lobby-card">
          <h3>🎭 내 캐릭터</h3>
          <CharPicker value={mine.char} onChange={changeChar} />
          <div className="char-caption"><span className="skill">⭐ {charOf(mine.char).name} 능력: {charOf(mine.char).skill}</span></div>
          <h3>⚙️ 방 설정 {!isHost && <span className="count">방장만 변경 가능</span>}</h3>
          <div className="seg">
            {[[10, '⚡ 10R'], [20, '🍜 20R'], [30, '🐢 30R']].map(([v, l]) => (
              <button key={v} disabled={!isHost} className={(st.maxRounds || 20) === v ? 'on' : ''} onClick={() => setSettings({ maxRounds: v })}>{l}</button>
            ))}
          </div>
          <label className="toggle"><input type="checkbox" disabled={!isHost} checked={!!st.private} onChange={(e) => setSettings({ private: e.target.checked })} /> 🔒 비공개 방</label>
          <h3>💬 대기실 채팅</h3>
          <ChatBox messages={messages} onSend={send} placeholder="도발 한마디..." />
        </div>
      </div>
    </section>
  );
}
