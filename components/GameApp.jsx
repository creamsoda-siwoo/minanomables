'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/client/supabase';
import { getSession, store } from '@/lib/client/session';
import GameView from './GameView';

const TABLE = 'game_rooms';

export default function GameApp() {
  const [session, setSession] = useState(null);
  const [room, setRoom] = useState(null);
  const [toast, setToast] = useState(null);
  const [configError, setConfigError] = useState(null);
  const roomRef = useRef(null);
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
    const saved = store.get('dwt-room');
    const name = store.get('dwt-name');
    (async () => {
      if (urlCode && name) { await api('join', { code: urlCode.toUpperCase(), name }, { silent: true }); return; }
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
    store.set('dwt-room', code);
    window.history.replaceState(null, '', `?room=${code}`);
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
    if (room && session && !room.players.some((p) => p.id === session.pid)) leaveToLobby('방에서 나왔습니다.');
  }, [room, session, leaveToLobby]);

  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn); }, []);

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
  if (!room || !session) screen = <Lobby api={api} showToast={showToast} />;
  else if (room.status === 'lobby') screen = <Waiting room={room} me={session.pid} api={api} onLeave={() => leaveToLobby()} showToast={showToast} />;
  else screen = <GameView key={room.code + room.created_at} room={room} me={session.pid} api={api} subscribe={subscribe} onExit={() => leaveToLobby()} />;

  return (
    <>
      {screen}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}

// ---------------- 로비 ----------------
function Lobby({ api, showToast }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setName(store.get('dwt-name') || '');
    const urlCode = new URLSearchParams(window.location.search).get('room');
    if (urlCode) setCode(urlCode.toUpperCase());
    const sb = supabase();
    const load = async () => {
      const since = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
      const { data } = await sb.from(TABLE).select('code,host,players,updated_at').eq('status', 'lobby').gt('updated_at', since).order('updated_at', { ascending: false }).limit(20);
      setRooms((data || []).filter((r) => r.players.length < 4));
    };
    load();
    let t;
    const ch = sb.channel('lobby-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, () => { clearTimeout(t); t = setTimeout(load, 300); })
      .subscribe();
    const iv = setInterval(load, 10000);
    return () => { sb.removeChannel(ch); clearInterval(iv); clearTimeout(t); };
  }, []);

  const needName = () => {
    const n = name.trim();
    if (!n) { showToast('닉네임을 입력하세요'); return null; }
    store.set('dwt-name', n);
    return n;
  };
  const run = async (fn) => { if (busy) return; setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const create = () => run(async () => { const n = needName(); if (n) await api('create', { name: n }); });
  const join = (c) => run(async () => { const n = needName(); if (n && c) await api('join', { code: c.trim().toUpperCase(), name: n }); });

  return (
    <section id="lobby" className="screen">
      <div className="lobby-card">
        <h1 className="logo">킹받는 주사위 월드<small>KINGBAT DICE WORLD · 병맛 3D 실시간 보드게임</small></h1>
        <label className="field">닉네임<input value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="닉네임 (예: 주사위장인)" /></label>
        <button className="btn primary big" disabled={busy} onClick={create}>🏠 방 파기</button>
        <div className="join-row">
          <input value={code} maxLength={5} placeholder="방 코드" onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && join(code)} />
          <button className="btn" disabled={busy} onClick={() => join(code)}>입장</button>
        </div>
        <h3>열려 있는 방</h3>
        <ul className="room-list">
          {rooms.length === 0 && <li className="empty">아직 열린 방이 없어요... 직접 파세요</li>}
          {rooms.map((r) => {
            const host = r.players.find((p) => p.id === r.host);
            return (
              <li key={r.code}>
                <span><b>{r.code}</b> · {host ? host.name : ''}의 방 ({r.players.length}/4)</span>
                <button className="btn small blue" disabled={busy} onClick={() => join(r.code)}>입장</button>
              </li>
            );
          })}
        </ul>
        <Rules />
      </div>
    </section>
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
        <li>🏆 승리: 전원 파산 · <b>트리플 독점</b>(색깔 세트 3개) · <b>라인 독점</b>(한 줄 전부) · <b>관광지 독점</b>(4곳) · 30라운드 후 부자 1등</li>
        <li>🎯 굴리기 전에 <b>홀/짝</b>을 고르면 그 쪽이 잘 나옴 (기분 탓 아님)</li>
      </ul>
    </details>
  );
}

// ---------------- 대기실 ----------------
function Waiting({ room, me, api, onLeave, showToast }) {
  const isHost = room.host === me;
  const n = room.players.length;
  const copy = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    try { await navigator.clipboard.writeText(url); showToast('초대 링크를 복사했어요!'); } catch { showToast(url); }
  };
  return (
    <section id="waiting" className="screen">
      <div className="lobby-card">
        <h2>대기실</h2>
        <div className="code-box">방 코드 <b>{room.code}</b> <button className="btn small" onClick={copy}>🔗 초대 링크 복사</button></div>
        <ul className="wait-players">
          {room.players.map((p) => (
            <li key={p.id}>
              <span className="dot" style={{ background: p.color }} />{p.name}
              {p.isBot && <span className="tag">BOT</span>}
              {p.id === room.host && <span className="tag">👑 방장</span>}
              {p.id === me && <span className="tag">나</span>}
              {isHost && p.id !== me && <button className="btn small kick" onClick={() => api('kick', { id: p.id })}>내보내기</button>}
            </li>
          ))}
          {Array.from({ length: 4 - n }, (_, k) => <li key={'e' + k} style={{ opacity: 0.45 }}>빈 자리</li>)}
        </ul>
        <div className="row">
          <button className="btn" disabled={!isHost || n >= 4} onClick={() => api('addBot')}>🤖 봇 추가</button>
          <button className="btn primary" disabled={!isHost || n < 2} onClick={() => api('start')}>▶ 게임 시작</button>
        </div>
        <p className="hint">{isHost ? (n < 2 ? '친구를 부르거나 봇이라도 넣으세요 (2~4명)' : '준비되면 시작! 우정 파괴 주의') : '방장이 시작 버튼 누르길 기다리는 중... (방장 뭐함?)'}</p>
        <button className="btn ghost" onClick={async () => { await api('leave'); onLeave(); }}>나가기</button>
      </div>
    </section>
  );
}
