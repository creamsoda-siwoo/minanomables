'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MINIGAMES, puzzle } from '@/lib/game/minigames';

// 미니게임 미션 화면: 인트로(3,2,1) → 플레이 → 결과 제출
export default function MiniGame({ game, seed, onDone, party = false }) {
  const info = MINIGAMES[game];
  const pz = useMemo(() => puzzle(game, seed), [game, seed]);
  const [stage, setStage] = useState('intro'); // intro | count | play | sent
  const [count, setCount] = useState(3);
  const sent = useRef(false);

  const finish = (result) => {
    if (sent.current) return;
    sent.current = true;
    setStage('sent');
    onDone(result);
  };

  useEffect(() => {
    if (stage !== 'count') return;
    if (count <= 0) { setStage('play'); return; }
    const t = setTimeout(() => setCount((c) => c - 1), 600);
    return () => clearTimeout(t);
  }, [stage, count]);

  return (
    <div className="modal mg-modal">
      <div className="modal-card mg-card">
        <div className="mg-head"><span className="mg-emoji">{info.emoji}</span><div><small>{party ? '🎉 다같이 미션! 모두 동시에 도전 중' : '돌발 미션!'}</small><h3>{info.name}</h3></div></div>
        {stage === 'intro' && (
          <>
            <p className="mg-how">{info.how}</p>
            {party
              ? <div className="mg-grades"><span>🥇 1등 +200만</span><span>🥈 2등 +80만</span><span className="f">꼴찌 벌금 -50만</span></div>
              : <div className="mg-grades"><span>S +250만</span><span>A +150만</span><span>B +60만</span><span className="f">F 벌금 -80만</span></div>}
            <button className="btn primary big" onClick={() => setStage('count')}>도전! 🔥</button>
            <button className="btn ghost" onClick={() => finish({ giveUp: true })}>도망치기 (F 처리)</button>
          </>
        )}
        {stage === 'count' && <div className="mg-count">{count > 0 ? count : 'GO!'}</div>}
        {stage === 'play' && game === 'mash' && <Mash seconds={info.seconds} onEnd={finish} />}
        {stage === 'play' && game === 'ramen' && <Ramen pz={pz} onEnd={finish} />}
        {stage === 'play' && game === 'reaction' && <Reaction pz={pz} onEnd={finish} />}
        {stage === 'play' && game === 'memory' && <Memory pz={pz} onEnd={finish} />}
        {stage === 'play' && game === 'math' && <Mathy pz={pz} onEnd={finish} />}
        {stage === 'sent' && <div className="mg-count small">채점 중... 두근두근</div>}
      </div>
    </div>
  );
}

function useTimeLeft(seconds, onZero) {
  const [left, setLeft] = useState(seconds);
  const cb = useRef(onZero);
  cb.current = onZero;
  useEffect(() => {
    const t0 = performance.now();
    const iv = setInterval(() => {
      const l = Math.max(0, seconds - (performance.now() - t0) / 1000);
      setLeft(l);
      if (l <= 0) { clearInterval(iv); cb.current(); }
    }, 50);
    return () => clearInterval(iv);
  }, [seconds]);
  return left;
}

function TimeBar({ left, total }) {
  return <div className="mg-time"><div style={{ transform: `scaleX(${left / total})` }} /></div>;
}

// 1) 연타: 돼지저금통 지키기
function Mash({ seconds, onEnd }) {
  const [taps, setTaps] = useState(0);
  const tapsRef = useRef(0);
  const left = useTimeLeft(seconds, () => onEnd({ taps: tapsRef.current }));
  const hit = (e) => { e.preventDefault(); tapsRef.current += 1; setTaps(tapsRef.current); };
  return (
    <>
      <TimeBar left={left} total={seconds} />
      <div className="mg-big">{taps}<small>번</small></div>
      <button className="mg-pig" onPointerDown={hit} style={{ transform: `scale(${1 + (taps % 2) * 0.08}) rotate(${(taps % 3 - 1) * 6}deg)` }}>🐷</button>
      <p className="hint">{taps < 18 ? '도둑이 통장을 노린다!!' : taps < 30 ? '조금만 더!!!' : taps < 40 ? '손가락 불난다 🔥' : '인간 맞음?'}</p>
    </>
  );
}

// 2) 타이밍: 라면 물 맞추기
function Ramen({ pz, onEnd: endCb }) {
  const endRef = useRef(endCb); endRef.current = endCb;
  const onEnd = (r) => endRef.current(r);
  const [lvl, setLvl] = useState(0);
  const lvlRef = useRef(0);
  const stopped = useRef(false);
  useEffect(() => {
    let raf; const t0 = performance.now();
    const step = () => {
      if (stopped.current) return;
      const v = ((performance.now() - t0) / 1000) * pz.speed;
      lvlRef.current = v; setLvl(v);
      if (v >= 1.15) { stopped.current = true; onEnd({ pos: v }); return; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pz.speed]);
  const stop = () => { if (stopped.current) return; stopped.current = true; onEnd({ pos: lvlRef.current }); };
  return (
    <>
      <div className="mg-pot" onPointerDown={stop}>
        <div className="mg-water" style={{ height: `${Math.min(lvl, 1.15) / 1.15 * 100}%` }} />
        <div className="mg-line" style={{ bottom: `${pz.target / 1.15 * 100}%` }}><span>여기!</span></div>
        <div className="mg-noodle">🍜</div>
      </div>
      <button className="btn primary big" onPointerDown={stop}>STOP! ✋</button>
    </>
  );
}

// 3) 반응속도: 화장실 눈치게임
function Reaction({ pz, onEnd: endCb }) {
  const endRef = useRef(endCb); endRef.current = endCb;
  const onEnd = (r) => endRef.current(r);
  const [green, setGreen] = useState(false);
  const at = useRef(0);
  const done = useRef(false);
  useEffect(() => {
    const t = setTimeout(() => { at.current = performance.now(); setGreen(true); }, pz.wait);
    const give = setTimeout(() => { if (!done.current) { done.current = true; onEnd({ ms: 5000 }); } }, pz.wait + 2500);
    return () => { clearTimeout(t); clearTimeout(give); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pz.wait]);
  const tap = (e) => {
    e.preventDefault();
    if (done.current) return;
    done.current = true;
    if (!green) onEnd({ early: true });
    else onEnd({ ms: Math.round(performance.now() - at.current) });
  };
  return (
    <button className={`mg-door ${green ? 'go' : ''}`} onPointerDown={tap}>
      <span className="mg-door-icon">{green ? '🟢🚽' : '🔴🚪'}</span>
      <b>{green ? '지금!!! 탭!' : '사용 중... 기다려...'}</b>
    </button>
  );
}

// 4) 기억력: 엄마 심부름
function Memory({ pz, onEnd }) {
  const [phase, setPhase] = useState('show');
  const [picks, setPicks] = useState([]);
  useEffect(() => { const t = setTimeout(() => setPhase('pick'), 2600); return () => clearTimeout(t); }, []);
  const left = useTimeLeft(10, () => onEnd({ picks }));
  const toggle = (i) => {
    const next = picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i];
    setPicks(next);
    if (next.length === 4) setTimeout(() => onEnd({ picks: next }), 250);
  };
  if (phase === 'show') {
    return (
      <>
        <p className="mg-how">👩 &quot;이거 4개 사와! 딱 한 번만 말한다?&quot;</p>
        <div className="mg-items">{pz.shown.map((i) => <div key={i} className="mg-item show">{pz.items[i]}</div>)}</div>
      </>
    );
  }
  return (
    <>
      <TimeBar left={left} total={10} />
      <p className="mg-how">뭐였더라... 4개 고르기 ({picks.length}/4)</p>
      <div className="mg-items">
        {pz.options.map((i) => <button key={i} className={`mg-item ${picks.includes(i) ? 'on' : ''}`} onClick={() => toggle(i)}>{pz.items[i]}</button>)}
      </div>
    </>
  );
}

// 5) 암산: 더치페이 계산
function Mathy({ pz, onEnd }) {
  const t0 = useRef(performance.now());
  const left = useTimeLeft(8, () => onEnd({ choice: null, ms: 8000 }));
  return (
    <>
      <TimeBar left={left} total={8} />
      <p className="mg-q">{pz.question}</p>
      <div className="mg-choices">
        {pz.choices.map((c) => <button key={c} className="btn" onClick={() => onEnd({ choice: c, ms: Math.round(performance.now() - t0.current) })}>{c}{pz.unit}</button>)}
      </div>
      <p className="hint">친구들: &quot;아직이야?&quot; 🙄</p>
    </>
  );
}
