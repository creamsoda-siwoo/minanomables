'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/client/supabase';
import { store } from '@/lib/client/session';
import { sfx, setMuted } from '@/lib/client/sfx';
import { bgm } from '@/lib/client/bgm';
import { Game } from '@/lib/game/engine';
import { botAction } from '@/lib/game/bot';
import { BOARD, LEVEL_NAMES, TOLL_MULT } from '@/lib/game/board';
import { MINIGAMES, GRADES, botResult } from '@/lib/game/minigames';
import { charOf } from '@/lib/game/characters';
import MiniGame from './MiniGame';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (v) => `${Number(v).toLocaleString('ko-KR')}만`;
const CARD_ICONS = { angel: '👩', discount: '🏷️', escape: '🧻', bonus: '🎟️', donate: '🛍️', gostart: '🏃', goisland: '🚽', gotravel: '🌀', festival: '🪩', back3: '🕺', forcesell: '😈', typhoon: '🤪', birthday: '🎂', dripfail: '🥶', mission: '🎮', swap: '🔄', cashswap: '🏦', pigeon: '🐦', sleep: '😴', wifi: '📶', refund: '🧾', robin: '🏹', title: '📛', mirror: '🪞', noise: '📢' };
const RARITY = { common: { label: '★ 일반', cls: 'c-common' }, rare: { label: '★★ 레어', cls: 'c-rare' }, legend: { label: '★★★ 전설', cls: 'c-legend' } };
const EMOTES = ['😂', '🤡', '💩', '😭', '😡', '🙏', '🐔', '😎'];
const LEVEL_ICON = ['', '🟫', '🏠', '🏢', '🏨', '🏛️'];
const PHASE_TEXT = { roll: '손목 스냅 준비 중', travel: '어디로 순간이동할지 고민 중', build: '건물 올릴까 말까 고민 중', takeover: '강탈할까 말까 눈치 보는 중', select: '칸 고르는 중', minigame: '미니게임 미션 수행 중 (손에 땀)' };
const TILE_DESC = { start: '지나가면 월급 300만 (스쳐감). 딱 도착하면 내 땅 1단계 공짜 업그레이드', island: '휴지 없음. 3턴 갇힘. 더블이면 탈출', festival: '내 땅 하나에서 파티! 통행료 2배', travel: '다음 턴 아무 데나 순간이동', card: '아무말 카드를 뽑습니다. 결과는 책임 못 짐', tax: '부동산 가치의 10% 증발', minigame: '미니게임 미션! 잘하면 상금, 못하면 벌금' };

// 캐릭터 말풍선 대사
const LINES = {
  pay: ['내 돈...', '통장 살려', 'ㅠㅠㅠ', '이건 사기야', '엄마...', '텅장 각'],
  earn: ['개꿀 ㅋ', '감사합니다 고객님^^', '돈 냄새~', '부자 되는 중', '오예'],
  double: ['더블 가즈아', '손목 스냅 미쳤다', '주사위 장인 등판'],
  card: ['뭐야 이거', '아무말이네 진짜', '헐'],
  stolen: ['내 땅!!!', '경찰 불러', '어이없음', '복수한다'],
  steal: ['ㅋㅋㅋ 내꺼', '이제 내 땅임', '미안 (안 미안)'],
  broke: ['인생...', '파산 실화?', '다음 생에...'],
  win: ['인간 승리!', '나 천재인 듯', '박수 쳐'],
  fail: ['킹받네', '손가락이 미끄러짐', '다시 해 다시'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// DB 행 → 화면용 상태
function toView(row) {
  const g = Game.fromJSON(row.game);
  return { ...g.publicState(), deadline: row.deadline, recvAt: row._recvAt, updatedAt: row.updated_at, roomPlayers: row.players, host: row.host };
}

export default function GameView({ room, me, api, subscribe, onExit, spectator = false }) {
  const [bgmOn, setBgmOn] = useState(bgm.enabled);
  useEffect(() => bgm.subscribe(setBgmOn), []);
  const wrapRef = useRef(null);
  const fxRef = useRef(null);
  const sceneRef = useRef(null);
  const queue = useRef([]);
  const processing = useRef(false);
  const lastVersion = useRef(null);
  const viewRef = useRef(null);
  const chanRef = useRef(null);

  const [sceneReady, setSceneReady] = useState(false);
  const [view, setView] = useState(null);
  const [locked, setLocked] = useState(true);
  const [status, setStatus] = useState('');
  const [log, setLog] = useState([]);
  const [chat, setChat] = useState([]);
  const [card, setCard] = useState(null);
  const [tip, setTip] = useState(null);
  const [online, setOnline] = useState({});
  const [parity, setParity] = useState(null);
  const [acting, setActing] = useState(false);
  const [muted, setMutedState] = useState(false);
  const [panelOpen, setPanelOpen] = useState(null);
  const [chatText, setChatText] = useState('');
  const [news, setNews] = useState(null);
  const [lowfx, setLowfx] = useState(false);
  const [partyRank, setPartyRank] = useState(null);
  const [autoMode, setAutoMode] = useState('off'); // off | roll | full
  const gameRef = useRef(null);
  const autoDone = useRef(null);

  useEffect(() => {
    const m = store.get('dwt-muted') === '1'; setMutedState(m); setMuted(m);
    const a = store.get('dwt-auto'); if (a === 'roll' || a === 'full') setAutoMode(a);
    setLowfx(store.get('dwt-lowfx') === '1');
  }, []);

  // ---------- 화면 효과 ----------
  const fx = useCallback((cls, text, pos, life = 1700) => {
    if (!fxRef.current || !pos) return;
    const d = document.createElement('div');
    d.className = cls; d.textContent = text;
    d.style.left = pos.x + 'px'; d.style.top = pos.y + 'px';
    fxRef.current.appendChild(d);
    setTimeout(() => d.remove(), life);
  }, []);
  const banner = useCallback((text) => fx('banner', text, { x: window.innerWidth / 2, y: window.innerHeight * 0.3 }), [fx]);
  const say = useCallback((pid, lines) => {
    const p = sceneRef.current?.pawnScreenPos(pid);
    if (p) fx('bubble text say', pick(lines), { x: p.x, y: p.y - 40 }, 2000);
  }, [fx]);

  // ---------- 3D 씬 ----------
  useEffect(() => {
    let disposed = false;
    import('@/lib/BoardScene').then(({ BoardScene }) => {
      if (disposed) return;
      sceneRef.current = new BoardScene(wrapRef.current, BOARD, { low: store.get('dwt-lowfx') === '1' });
      setSceneReady(true);
    });
    return () => { disposed = true; sceneRef.current?.dispose(); sceneRef.current = null; };
  }, []);

  // ---------- 이벤트 연출 ----------
  const pname = (st, id) => st.players.find((p) => p.id === id)?.name || '?';
  const playEvent = useCallback(async (e, st) => {
    const scene = sceneRef.current;
    switch (e.type) {
      case 'log': setLog((l) => [...l.slice(-119), e.msg]); break;
      case 'dice':
        sfx.dice();
        setStatus(`${pname(st, e.pid)}님이 주사위를 굴립니다...`);
        await scene.rollDice(e.d[0], e.d[1]);
        fx('float big', `🎲 ${e.d[0] + e.d[1]}${e.d[0] === e.d[1] ? ' 더블!' : ''}`, { x: window.innerWidth / 2, y: window.innerHeight * 0.4 });
        if (e.d[0] === e.d[1]) { banner('더블! 개꿀'); say(e.pid, LINES.double); }
        break;
      case 'move': {
        setStatus(`${pname(st, e.pid)}님 이동 중...`);
        const tick = setInterval(sfx.step, 145);
        await scene.movePawn(e.pid, e.path);
        clearInterval(tick);
        break;
      }
      case 'jump': await scene.jumpPawn(e.pid, e.to); break;
      case 'money':
        if (!e.delta) break;
        fx(`float ${e.delta > 0 ? 'plus' : 'minus'}`, `${e.delta > 0 ? '+' : ''}${fmt(e.delta)}`, scene.pawnScreenPos(e.pid));
        if (e.delta > 0) sfx.coin();
        break;
      case 'toll': sfx.fart(); say(e.pid, LINES.pay); setTimeout(() => say(e.to, LINES.earn), 400); await sleep(180); break;
      case 'card':
        setCard(e.card);
        if (e.card.rarity === 'legend') { sfx.jackpot(); banner('✨ 전설 카드 ✨'); sceneRef.current?.celebrate('#ffd54f'); } else sfx.fanfare();
        say(e.pid, e.card.rarity === 'legend' ? ['이게 뜬다고?', '전설 실화?', '손 떨려'] : LINES.card);
        await sleep(1100);
        setCard(null);
        break;
      case 'build': sfx.build(); scene.updateTiles(st.tiles, st.players); if (e.level === 5) { banner('랜드마크 플렉스!'); sfx.landmark(); } await sleep(180); break;
      case 'takeover': banner('강탈 ㅋㅋ'); say(e.from, LINES.stolen); setTimeout(() => say(e.pid, LINES.steal), 600); scene.updateTiles(st.tiles, st.players); sfx.build(); await sleep(240); break;
      case 'festival': banner('파티각!'); scene.updateTiles(st.tiles, st.players); sfx.fanfare(); break;
      case 'sold': scene.updateTiles(st.tiles, st.players); break;
      case 'bankrupt': banner(`${pname(st, e.pid)} 텅장 ㅠㅠ`); say(e.pid, LINES.broke); sfx.pay(); await sleep(400); break;
      case 'minigame':
        sfx.fanfare();
        banner(`${MINIGAMES[e.game].emoji} 돌발 미션!`);
        setStatus(`${pname(st, e.pid)}님 [${MINIGAMES[e.game].name}] 도전!`);
        await sleep(800);
        break;
      case 'minigameResult': {
        const gr = GRADES[e.grade];
        banner(`${e.grade}등급 · ${gr.title}`);
        if (e.reward > 0) { sfx.fanfare(); say(e.pid, LINES.win); } else { sfx.boing(); say(e.pid, LINES.fail); }
        await sleep(1250);
        break;
      }
      case 'party':
        sfx.fanfare();
        banner('🎉 다같이 미션!');
        setStatus(`다같이 [${MINIGAMES[e.game].name}] 대결!`);
        await sleep(900);
        break;
      case 'partyResult':
        sfx.fanfare();
        setPartyRank({ game: e.game, ranking: e.ranking, players: st.players });
        e.ranking.forEach((r, k) => setTimeout(() => say(r.pid, k === 0 ? LINES.win : k === e.ranking.length - 1 ? LINES.fail : ['나쁘지 않아', 'ㅇㅋ']), 300 + k * 250));
        setTimeout(() => setPartyRank(null), 3200);
        await sleep(2800);
        break;
      case 'jackpot':
        sfx.jackpot(); setTimeout(sfx.fanfare, 700);
        banner(`💰 잭팟 ${fmt(e.amount)}!!!`);
        say(e.pid, ['부자다!!!', '이게 다 내꺼?', '잭팟 실화?']);
        sceneRef.current?.celebrate('#ffd54f');
        await sleep(1300);
        break;
      case 'sleepSkip':
        say(e.pid, ['zzZ...', '5분만...', '알람 언제 울림?']);
        await sleep(500);
        break;
      case 'news':
        sfx.turn();
        setNews(e.text);
        setTimeout(() => setNews(null), 3200);
        await sleep(1850);
        break;
      case 'gameover': {
        const w = st.players.find((p) => p.id === e.winner);
        sfx.fanfare();
        if (w) scene.celebrate(w.color);
        break;
      }
    }
  }, [banner, fx, say]);

  const pump = useCallback(async () => {
    if (processing.current || !sceneRef.current) return;
    processing.current = true;
    try {
      while (queue.current.length) {
        const row = queue.current.shift();
        if (!row.game || (lastVersion.current != null && row.version <= lastVersion.current)) continue;
        const st = toView(row);
        const prev = viewRef.current;
        const fast = !prev || row.version !== lastVersion.current + 1 || queue.current.length > 2 || document.hidden;
        const scene = sceneRef.current;
        if (!scene) break;
        if (!prev) scene.updateTiles(st.tiles, st.players);
        scene.syncPlayers(prev ? prev.players : st.players, prev ? prev.current : st.current);
        if (!fast && row.events?.length) {
          setLocked(true);
          for (const e of row.events) await playEvent(e, st);
        } else if (prev && row.events?.length && !document.hidden) {
          // 중간 상태를 건너뛰어도 결과 화면(순위·속보·잭팟·게임 종료)은 꼭 보여주기
          const MUST = new Set(['partyResult', 'news', 'jackpot', 'gameover', 'minigameResult']);
          const must = row.events.filter((e) => MUST.has(e.type));
          if (must.length) { setLocked(true); for (const e of must) await playEvent(e, st); }
        }
        lastVersion.current = row.version;
        viewRef.current = st;
        gameRef.current = row.game;
        scene.updateTiles(st.tiles, st.players);
        scene.syncPlayers(st.players, st.current);
        setLog(st.log);
        setView(st);
        setLocked(false);
        if (prev && prev.current !== st.current && st.current === me && st.phase !== 'gameover') { sfx.turn(); banner('내 차례 ㄱㄱ'); }
        // 1위가 바뀌면 역전 알림
        const leader = (v) => [...v.players].filter((x) => x.alive).sort((a, b) => b.assets - a.assets)[0];
        if (prev && st.phase !== 'gameover') {
          const a0 = leader(prev), a1 = leader(st);
          if (a0 && a1 && a0.id !== a1.id && a1.assets > a0.assets * 1.02 && st.round > 1) {
            setTimeout(() => { banner(`👑 ${a1.name} 1위 등극!`); say(a1.id, ['역전 ㅋㅋ', '1등 맛 좋네', '비켜 비켜']); }, 300);
          }
        }
      }
    } finally { processing.current = false; }
  }, [playEvent, me, banner]);

  useEffect(() => {
    if (!sceneReady) return;
    queue.current.push(room);
    pump();
    return subscribe((row) => { queue.current.push(row); pump(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneReady]);

  // ---------- 봇 차례 / 시간 초과 진행 요청 ----------
  // 서버가 상주하지 않으므로, 방에 있는 클라이언트들이 정해진 시각에 tick을 요청합니다. (서버가 시각·버전 검증)
  useEffect(() => {
    if (room.status !== 'playing' || !room.game) return;
    const g = room.game;
    const cur = g.players[g.turn];
    const rp = room.players.find((p) => p.id === cur.id);
    const isBot = !rp || rp.isBot;
    const due = Date.parse(((g.phase !== 'party' && isBot) ? room.bot_at : room.deadline) || '');
    if (!due) return;
    const offset = Date.parse(room.updated_at) - room._recvAt; // 서버시각 - 내시각 (대략)
    const amHost = room.host === me;
    const jitter = amHost ? 0 : 1200 + Math.random() * 1200;
    let t;
    let cancelled = false;
    const fire = async () => {
      const r = await api('tick', { gameVersion: g.version }, { silent: true });
      if (!cancelled && !r.ok && r.status === 425) {
        const wait = parseInt(String(r.error).split(':')[1], 10) || 500;
        t = setTimeout(fire, wait + 150);
      }
    };
    t = setTimeout(fire, Math.max(0, due - (Date.now() + offset)) + jitter);
    return () => { cancelled = true; clearTimeout(t); };
  }, [room, me, api]);

  // ---------- 접속 상태 / 채팅 ----------
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`room:${room.code}`, { config: { presence: { key: me }, broadcast: { self: true } } });
    ch.on('presence', { event: 'sync' }, () => setOnline(Object.fromEntries(Object.keys(ch.presenceState()).map((k) => [k, true]))))
      .on('broadcast', { event: 'chat' }, ({ payload }) => {
        const m = { id: String(payload.id), name: String(payload.name).slice(0, 12), color: String(payload.color).slice(0, 9), text: String(payload.text).slice(0, 120) };
        setChat((c) => [...c.slice(-80), m]);
        fx('bubble text', m.text, bubblePos(m.id), 2100);
      })
      .on('broadcast', { event: 'emote' }, ({ payload }) => {
        if (EMOTES.includes(payload.e)) fx('bubble', payload.e, bubblePos(String(payload.id)), 2100);
      })
      .subscribe(async (s) => { if (s === 'SUBSCRIBED') await ch.track({ at: Date.now() }); });
    chanRef.current = ch;
    return () => { sb.removeChannel(ch); chanRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.code, me]);

  const bubblePos = (pid) => {
    const p = sceneRef.current?.pawnScreenPos(pid);
    return p ? { x: p.x, y: p.y - 30 } : null;
  };
  const myInfo = () => room.players.find((p) => p.id === me) || { name: `👀${(store.get('dwt-name') || '관전자').slice(0, 10)}`, color: '#8a8fa3' };
  const sendChat = (e) => {
    e.preventDefault();
    const text = chatText.trim();
    if (text && chanRef.current) chanRef.current.send({ type: 'broadcast', event: 'chat', payload: { id: me, name: myInfo().name, color: myInfo().color, text } });
    setChatText('');
  };
  const sendEmote = (em) => chanRef.current?.send({ type: 'broadcast', event: 'emote', payload: { id: me, e: em } });

  // ---------- 액션 ----------
  const act = useCallback(async (action) => {
    if (acting || !viewRef.current) return;
    setActing(true);
    await api('action', { action, gameVersion: viewRef.current.version });
    setActing(false);
  }, [acting, api]);

  const mine = view && !locked && view.current === me && view.phase !== 'gameover';

  // ---------- 다같이 미션 ----------
  const meAlive = view && view.players.find((p) => p.id === me)?.alive;
  const partyTodo = !!(view && !locked && view.phase === 'party' && meAlive && !view.pending.results[me]);
  const partySent = useRef(null);
  useEffect(() => {
    if (!partyTodo || autoMode !== 'full' || partySent.current === view.pending.seed) return;
    partySent.current = view.pending.seed;
    const t = setTimeout(() => act({ type: 'partyResult', result: botResult(view.pending.game, view.pending.seed) }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partyTodo, autoMode]);

  // ---------- 자동 모드 ----------
  // roll: 내 차례 주사위만 자동 / full: 모든 결정을 AI(봇 로직)가 대신
  const changeAuto = (m) => { setAutoMode(m); store.set('dwt-auto', m); };
  useEffect(() => {
    if (!mine || acting || autoMode === 'off') return;
    if (autoDone.current === view.version) return; // 같은 상태에서 두 번 보내지 않기
    const meP = view.players.find((p) => p.id === me);
    let action = null;
    if (autoMode === 'full') {
      try {
        const g = Game.fromJSON(gameRef.current);
        action = botAction(g, g.player(me));
      } catch { action = null; }
    } else if (view.phase === 'roll' && !(meP && meP.island > 0 && meP.cards.includes('escape'))) {
      action = { type: 'roll', parity };
    }
    if (!action) return;
    const t = setTimeout(() => { autoDone.current = view.version; act(action); }, autoMode === 'full' ? 450 : 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, view, autoMode, acting]);

  // 칸 하이라이트
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.paused = !!(autoMode !== 'full' && ((mine && view.phase === 'minigame') || partyTodo));
    if (mine && view.phase === 'travel') scene.highlight(BOARD.map((b, i) => i).filter((i) => i !== 24));
    else if (mine && view.phase === 'select') scene.highlight(view.pending.tiles);
    else scene.highlight(null);
  }, [mine, view, autoMode, partyTodo]);

  // 칸 클릭 / 호버
  const handlers = useRef({});
  handlers.current = {
    click(i) {
      if (mine && view.phase === 'travel' && i !== 24) return act({ type: 'travel', tile: i });
      if (mine && view.phase === 'select' && view.pending.tiles.includes(i)) return act({ type: 'select', tile: i });
      const p = sceneRef.current.tileScreenPos(i);
      setTip({ i, x: p.x, y: p.y, sticky: Date.now() });
    },
    hover(i, e) { setTip(i == null ? null : { i, x: e.clientX + 14, y: e.clientY + 14 }); },
  };
  useEffect(() => {
    if (!sceneReady) return;
    sceneRef.current.onTileClick = (i) => handlers.current.click(i);
    sceneRef.current.onTileHover = (i, e) => handlers.current.hover(i, e);
  }, [sceneReady]);
  useEffect(() => {
    if (!tip?.sticky) return;
    const t = setTimeout(() => setTip(null), 2500);
    return () => clearTimeout(t);
  }, [tip]);

  const exit = async () => {
    if (spectator) { onExit(); return; }
    if (view && view.phase !== 'gameover' && !window.confirm('나가면 봇이 대신 플레이합니다. 봇이 더 잘할 수도? 나갈까요?')) return;
    await api('leave');
    onExit();
  };

  const toggleMute = () => { const m = !muted; setMutedState(m); setMuted(m); store.set('dwt-muted', m ? '1' : '0'); };

  // ---------- 렌더 ----------
  const cur = view?.players.find((p) => p.id === view.current);
  const meP = view?.players.find((p) => p.id === me);

  return (
    <section id="game" className="screen">
      <div id="canvasWrap" ref={wrapRef} />
      {view && <Players view={view} me={me} online={online} />}
      <div id="topbar">
        {view && <span id="roundInfo">라운드 {Math.min(view.round, view.maxRounds)} / {view.maxRounds}</span>}
        {view && <span className="jackpot" title="벌금·세금이 쌓이는 잭팟! 파티각 칸에 도착하면 가져가요">💰 {fmt(view.jackpot || 0)}</span>}
        {spectator && <span className="spect-badge">👀 관전 중</span>}
        {(() => { const n = Object.keys(online).filter((id) => !room.players.some((p) => p.id === id)).length; return n > 0 && !spectator ? <span className="spect-badge">👀 {n}</span> : null; })()}
        <button className="btn small ghost" title="배경음악" onClick={() => bgm.toggle()}>{bgmOn ? '🎵' : '🎶'}</button>
        <button className="btn small ghost" title="효과음" onClick={toggleMute}>{muted ? '🔇' : '🔊'}</button>
        <button className="btn small ghost" title="저사양 모드 (새로고침 후 적용)" onClick={() => { const on = store.get('dwt-lowfx') !== '1'; store.set('dwt-lowfx', on ? '1' : '0'); window.location.reload(); }}>{lowfx ? '🐢' : '⚡'}</button>
        <button className="btn small ghost" title="카메라 초기화" onClick={() => sceneRef.current?.resetCamera()}>🎥</button>
        <button className="btn small ghost" title="기록/채팅" onClick={() => setPanelOpen((o) => !(o ?? (window.innerWidth > 820)))}>💬</button>
        <button className="btn small ghost" title="나가기" onClick={exit}>🚪</button>
      </div>

      <div className="action-panel">
        <div className="turn-text">
          {!view ? '불러오는 중...' : locked ? status
            : view.phase === 'gameover' ? '게임 종료'
            : mine ? <MyTurnText view={view} meP={meP} />
            : view.phase === 'party' ? <>🎉 다같이 미션 대결 중! <span className="sub">1등 +200만 · 꼴찌 벌금</span></>
            : view.phase === 'minigame' ? <>{MINIGAMES[view.pending.game].emoji} {cur.name}님 [{MINIGAMES[view.pending.game].name}] 도전 중! <span className="sub">과연 결과는...?</span></>
            : <><span style={{ color: cur.color }}>●</span> {cur.name}님의 차례 <span className="sub">{PHASE_TEXT[view.phase]}...</span></>}
        </div>
        <TimerBar view={view} />
        {!spectator && <div className="auto-seg">
          {[['off', '✋ 수동'], ['roll', '🎲 자동 굴림'], ['full', '🤖 풀오토']].map(([v, l]) => (
            <button key={v} className={autoMode === v ? 'on' : ''} onClick={() => changeAuto(v)}>{l}</button>
          ))}
        </div>}
        <div className="actions">
          {view && !locked && meP && !meP.alive && view.phase !== 'gameover' && <span className="hint">파산했습니다. 관전 중...</span>}
          {spectator && view && view.phase !== 'gameover' && <span className="hint">👀 관전 중! 채팅·이모티콘으로 훈수 두기 가능</span>}
          {mine && <Actions view={view} meP={meP} act={act} acting={acting} parity={parity} setParity={setParity} />}
        </div>
      </div>

      <div className={`side-panel ${panelOpen === true ? 'open' : panelOpen === false ? 'closed' : ''}`}>
        <div className="log" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>
          {log.map((m, k) => <div key={k}>{m}</div>)}
        </div>
        <div className="chat" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>
          {chat.map((m, k) => <div key={k}><b style={{ color: m.color }}>{m.name}</b>{m.text}</div>)}
        </div>
        <div className="emotes">{EMOTES.map((e) => <button key={e} onClick={() => sendEmote(e)}>{e}</button>)}</div>
        <form className="chat-form" onSubmit={sendChat}>
          <input value={chatText} maxLength={120} onChange={(e) => setChatText(e.target.value)} placeholder="메시지 입력..." autoComplete="off" />
          <button className="btn small">전송</button>
        </form>
      </div>

      {mine && autoMode !== 'full' && view.phase === 'build' && <BuildModal view={view} act={act} acting={acting} />}
      {mine && autoMode !== 'full' && view.phase === 'takeover' && <TakeoverModal view={view} act={act} acting={acting} />}
      {mine && autoMode !== 'full' && view.phase === 'minigame' && <MiniGame key={view.pending.seed} game={view.pending.game} seed={view.pending.seed} onDone={(result) => act({ type: 'minigame', result })} />}
      {partyTodo && autoMode !== 'full' && <MiniGame key={'p' + view.pending.seed} party game={view.pending.game} seed={view.pending.seed} onDone={(result) => act({ type: 'partyResult', result })} />}
      {view && !locked && view.phase === 'party' && !partyTodo && (
        <div className="party-wait">🎉 다같이 미션 진행 중... {Object.keys(view.pending.results).length}/{view.players.filter((p) => p.alive).length}명 제출<br /><small>{view.players.filter((p) => p.alive && !view.pending.results[p.id]).map((p) => p.name).join(', ')}님 기다리는 중</small></div>
      )}
      {partyRank && (
        <div className="party-rank">
          <h4>🏁 {MINIGAMES[partyRank.game].name} 결과</h4>
          {partyRank.ranking.map((r, k) => {
            const p = partyRank.players.find((x) => x.id === r.pid) || {};
            return <div key={r.pid} className={`pr-row ${k === 0 ? 'win' : ''}`}><span>{['🥇', '🥈', '🥉', '🫠'][k] || '🫠'} {charOf(p.char).emoji} {p.name}</span><span>{r.grade}{r.prize ? ` · ${r.prize > 0 ? '+' : ''}${fmt(r.prize)}` : ''}</span></div>;
          })}
        </div>
      )}
      {news && <div className="news"><span className="news-tag">속보</span><span className="news-text">{news}</span></div>}
      {view && !locked && view.phase === 'gameover' && <GameOverModal view={view} me={me} api={api} exit={exit} />}

      {card && (
        <div className={`card-pop ${(RARITY[card.rarity] || RARITY.common).cls}`}>
          <div className="rarity">{(RARITY[card.rarity] || RARITY.common).label}</div>
          <div className="ic">{CARD_ICONS[card.id] || '🃏'}</div>
          <h4>{card.name}</h4>
          <p>{card.desc}</p>
        </div>
      )}
      {tip && view && <Tooltip tip={tip} view={view} />}
      <div id="fx" ref={fxRef} />
    </section>
  );
}

// ---------------- 하위 컴포넌트 ----------------
function Players({ view, me, online }) {
  return (
    <div className="players">
      {view.players.map((p) => {
        const rp = view.roomPlayers.find((x) => x.id === p.id) || {};
        const offline = !p.isBot && !online[p.id];
        const owned = view.tiles.filter((t) => t.owner === p.id).length;
        return (
          <div key={p.id} title={`${charOf(p.char).name}: ${charOf(p.char).skill}`} className={`pcard ${p.id === view.current && view.phase !== 'gameover' ? 'current' : ''} ${p.alive ? '' : 'dead'}`} style={{ '--c': p.color }}>
            <div className="name">
              {charOf(p.char).emoji} {p.name}{p.id === me && <span className="me">나</span>}{p.isBot && '🤖'}
              {offline && <span className="off">연결끊김</span>}
              {rp.afk && !p.isBot && <span className="off">자리비움</span>}
            </div>
            {p.title && <div className="ptitle">📛 {p.title}</div>}
            <div className="cash">{p.alive ? fmt(p.cash) : '파산'}</div>
            <div className="sub"><span>총자산 {fmt(p.assets)}</span><span>🏠{owned}</span><span>🔄{p.laps}바퀴</span></div>
            <div className="badges">{p.cards.map((c) => CARD_ICONS[c]).join('')}{p.island > 0 ? ` 🚽${p.island}` : ''}{p.sleep > 0 ? ' 😴' : ''}{p.travel ? ' 🌀' : ''}</div>
          </div>
        );
      })}
    </div>
  );
}

function MyTurnText({ view, meP }) {
  if (view.phase === 'roll' && meP.island > 0) return <>🚽 화장실 감금 중 (남은 {meP.island}턴) <span className="sub">더블 나오면 탈출! 휴지는... 없음</span></>;
  if (view.phase === 'travel') return <>🌀 순간이동! <span className="sub">보드에서 가고 싶은 칸을 콕 찍으세요</span></>;
  if (view.phase === 'select') return <>👆 {view.pending.prompt} <span className="sub">보드에서 반짝이는 칸을 클릭하세요</span></>;
  return <>🎯 내 차례 ㄱㄱ <span className="sub">{PHASE_TEXT[view.phase]}</span></>;
}

function TimerBar({ view }) {
  const ref = useRef(null);
  useEffect(() => {
    const iv = setInterval(() => {
      const el = ref.current;
      if (!el) return;
      if (!view || !view.deadline || view.phase === 'gameover') { el.style.transform = 'scaleX(0)'; return; }
      const offset = Date.parse(view.updatedAt) - view.recvAt;
      const left = Date.parse(view.deadline) - (Date.now() + offset);
      el.style.transform = `scaleX(${Math.max(0, Math.min(1, left / 20000))})`;
    }, 200);
    return () => clearInterval(iv);
  }, [view]);
  return <div className="timer"><div ref={ref} /></div>;
}

function Actions({ view, meP, act, acting, parity, setParity }) {
  const pd = view.pending;
  if (view.phase === 'roll') {
    return (
      <>
        {meP.island > 0 && meP.cards.includes('escape') && <button className="btn gold" disabled={acting} onClick={() => act({ type: 'escapeCard' })}>🧻 비상 휴지 사용</button>}
        {meP.island > 0 && <button className="btn" disabled={acting || meP.cash < 100} onClick={() => act({ type: 'escape' })}>🔑 열쇠공 부르기 ({fmt(100)})</button>}
        <div className="parity">
          {[[null, '운빨'], ['odd', '홀'], ['even', '짝']].map(([v, label]) => (
            <button key={label} className={parity === v ? 'on' : ''} onClick={() => setParity(v)}>{label}</button>
          ))}
        </div>
        <button className="btn primary roll-btn" disabled={acting} onClick={() => act({ type: 'roll', parity })}>🎲 굴려라 인생아</button>
      </>
    );
  }
  if (view.phase === 'travel') return <button className="btn" disabled={acting} onClick={() => act({ type: 'pass' })}>포탈 무시하고 걷기 🚶</button>;
  if (view.phase === 'select') {
    return (
      <>
        <select className="btn" value="" disabled={acting} onChange={(e) => e.target.value !== '' && act({ type: 'select', tile: Number(e.target.value) })}>
          <option value="">목록에서 선택…</option>
          {pd.tiles.map((i) => <option key={i} value={i}>{BOARD[i].name}</option>)}
        </select>
        <button className="btn" disabled={acting} onClick={() => act({ type: 'pass' })}>건너뛰기</button>
      </>
    );
  }
  return null;
}

function TileTitle({ i }) {
  const b = BOARD[i];
  return <>{b.groupColor && <span className="chip" style={{ background: b.groupColor }} />}{b.name}</>;
}

function BuildModal({ view, act, acting }) {
  const pd = view.pending, i = pd.tile, b = BOARD[i];
  const isLand = pd.from === 0;
  return (
    <div className="modal"><div className="modal-card">
      <h3><TileTitle i={i} /></h3>
      <p>
        {b.type === 'tourist' ? '관광지는 건물은 못 짓지만, 여러 곳 모으면 통행료가 떡상합니다.'
          : pd.from === 4 ? <>호텔까지 완성! 랜드마크 박으면 <b>강탈 불가</b> + 통행료 떡상. 플렉스 하시죠?</>
          : isLand ? '주인 없는 땅! 지금 사면 건물까지 한 번에 올릴 수 있어요.' : `현재: ${LEVEL_NAMES[pd.from]}. 더 올릴 수 있습니다. 영끌 ㄱ?`}
      </p>
      {pd.hotelLocked && <div className="note">🔒 호텔은 한 바퀴 돌고 와야 지을 수 있어요. 아직 짬이 부족함</div>}
      <div className="opt-list">
        {pd.options.map((o) => {
          const names = [];
          for (let l = pd.from + 1; l <= o.level; l++) names.push(`${LEVEL_ICON[l]} ${LEVEL_NAMES[l]}`);
          const toll = b.type === 'tourist' ? null : Math.round((b.price * TOLL_MULT[o.level]) / 10) * 10;
          return (
            <button key={o.level} className="opt" disabled={acting} onClick={() => act({ type: 'build', level: o.level })}>
              <span>{b.type === 'tourist' ? '🎡 관광지 구입' : names.join(' + ')}{toll ? <span className="toll">예상 통행료 {fmt(toll)}</span> : null}</span>
              <span className="cost">-{fmt(o.cost)}</span>
            </button>
          );
        })}
        <button className="btn" disabled={acting} onClick={() => act({ type: 'pass' })}>{isLand ? '안 사요 (아이쇼핑)' : '참는다'}</button>
      </div>
    </div></div>
  );
}

function TakeoverModal({ view, act, acting }) {
  const pd = view.pending, i = pd.tile;
  const owner = view.players.find((p) => p.id === pd.owner);
  return (
    <div className="modal"><div className="modal-card">
      <h3>💥 <TileTitle i={i} /> 강탈?</h3>
      <p><b style={{ color: owner.color }}>{owner.name}</b>님 땅입니다. 건설비 2배 내고 뺏을 수 있어요. 우정은... 잠시 넣어두세요<br />현재 건물: {LEVEL_NAMES[view.tiles[i].level]}</p>
      <div className="opt-list">
        <button className="opt" disabled={acting} onClick={() => act({ type: 'takeover' })}><span>😈 강탈하기</span><span className="cost">-{fmt(pd.cost)}</span></button>
        <button className="btn" disabled={acting} onClick={() => act({ type: 'pass' })}>착하게 살기 😇</button>
      </div>
    </div></div>
  );
}

function GameOverModal({ view, me, api, exit }) {
  const w = view.players.find((p) => p.id === view.winner);
  const ranked = [...view.players].sort((a, b) => (b.alive - a.alive) || (b.assets - a.assets));
  return (
    <div className="modal"><div className="modal-card">
      <div className="winner"><div className="trophy">🏆</div><h3 style={{ justifyContent: 'center' }}>{w ? w.name : '무승부'} 승리!</h3><p>{view.winReason}<br />나머지 분들은... 수고하셨습니다 ㅋ</p></div>
      <ul className="rank">
        {ranked.map((p, k) => <li key={p.id}><span>{k + 1}. <span style={{ color: p.color }}>●</span> {p.name}</span><span>{p.alive ? fmt(p.assets) : '파산'}</span></li>)}
      </ul>
      <div className="row">
        {view.host === me ? <button className="btn primary" onClick={() => api('rematch')}>🔁 한 판 더 (복수전)</button> : <span className="hint">방장이 다시 시작할 수 있어요</span>}
        <button className="btn" onClick={exit}>나가기</button>
      </div>
    </div></div>
  );
}

function Tooltip({ tip, view }) {
  const b = BOARD[tip.i], st = view.tiles[tip.i];
  const owner = st.owner && view.players.find((p) => p.id === st.owner);
  const style = { left: Math.min(tip.x, window.innerWidth - 190), top: Math.min(tip.y, window.innerHeight - 150) };
  return (
    <div className="tooltip" style={style}>
      <b>{b.name}</b>
      {TILE_DESC[b.type] && <><br />{TILE_DESC[b.type]}</>}
      {b.price && (
        <>
          <br />가격: {fmt(b.price)}
          {owner ? (
            <>
              <br />소유: <span style={{ color: owner.color }}>●</span> {owner.name}
              <br />건물: {b.type === 'tourist' ? '관광지' : LEVEL_NAMES[st.level]}
              <br />통행료: <b>{fmt(st.toll)}</b>{st.festival ? ' 🎉' : ''}
              {b.type === 'city' && st.level < 5 && <><br />강탈 비용: {fmt(st.value * 2)}</>}
            </>
          ) : <><br />주인 없음</>}
        </>
      )}
    </div>
  );
}
