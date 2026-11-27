# 🎲 킹받는 주사위 월드 (Kingbat Dice World)

방구석부터 달나라까지 사들이고, 통행료로 친구를 텅장 만드는 **병맛 3D 실시간 멀티플레이 보드게임**입니다.
**Next.js (App Router) + Supabase (Postgres · Realtime) + Three.js** 로 만들었고, Vercel에 배포되어 있습니다.

🌐 **플레이: https://kingbat-dice.vercel.app**

## 빠른 시작

### 1. Supabase 준비
- 프로젝트의 **SQL Editor**에서 `supabase/migrations/` 의 SQL 두 개를 순서대로 실행합니다.
  (또는 Supabase CLI: `npx supabase link --project-ref <ref>` → `npx supabase db push`)
- 게임 서버 비밀값을 만들고, 그 **sha256 해시**를 등록합니다:
  ```sql
  insert into public.game_server_secrets (hash)
  values (encode(sha256(convert_to('<긴 임의의 비밀값>', 'UTF8')), 'hex'));
  ```

### 2. 환경변수
```bash
cp .env.example .env.local
```

| 변수 | 설명 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon(publishable) 키 — 읽기 + Realtime |
| `GAME_SERVER_SECRET` | 위에서 만든 비밀값 — **서버 전용**, `game_rooms` 쓰기 함수 호출용 |

> service_role 키는 쓰지 않습니다. 게임 서버는 `game_rooms` 전용 RPC 함수만 호출할 수 있어서,
> 같은 Supabase 프로젝트의 다른 테이블에는 접근하지 못합니다.

### 3. 실행
```bash
npm install
npm run dev        # http://localhost:3000
```

### 로컬 Supabase로 개발 (Docker 필요)
```bash
npx supabase start          # 마이그레이션 자동 적용
npx supabase status         # API URL / anon key 를 .env.local 에 (GAME_SERVER_SECRET=local-dev-secret, seed.sql 로 자동 등록)
npm run dev
```

### 배포 (Vercel)
Vercel 프로젝트 `dice-world-tour`가 이 GitHub 저장소에 연결되어 있어서, push 하면 자동으로 배포됩니다.
새로 배포할 때는 저장소를 Vercel에 연결하고 위 환경변수 3개를 등록하면 됩니다.

## 실시간 구조

```
브라우저 ──(POST /api/rooms/:code)──▶ Next.js Route Handler ──(RPC + 비밀값)──▶ Supabase game_rooms
   ▲                                     · 게임 엔진으로 규칙 판정                       │
   │                                     · version 낙관적 잠금                           │
   └──────────── Supabase Realtime (postgres_changes) ◀─────────────────────────────────┘
   └──────────── Realtime Presence(접속 상태) / Broadcast(채팅·이모티콘)
```

- **서버 권위 방식**: 클라이언트는 행동만 요청하고, 판정은 항상 서버의 게임 엔진(`lib/game/engine.js`)이 합니다.
  RLS로 anon 키는 읽기만 가능하므로 브라우저에서 상태를 조작할 수 없습니다.
- **낙관적 잠금**: 모든 쓰기는 `version` 조건부 UPDATE라서 동시 요청이 와도 상태가 꼬이지 않습니다.
- **상주 서버 없이 봇/시간초과 처리**: 봇 차례나 제한시간이 되면 방의 클라이언트들이 `tick`을 요청하고,
  서버가 시각(`bot_at`/`deadline`)과 버전을 검증해 딱 한 번만 진행합니다. (방장이 먼저, 다른 사람은 백업)
- **플레이어 식별**: 브라우저마다 비밀 토큰을 만들고, 공개 ID는 그 해시입니다. 남의 ID를 알아도 대신 행동할 수 없습니다.
- 새로고침·연결 끊김 후 같은 브라우저로 오면 자동 재접속. 결정 제한시간 30초(시간 초과한 플레이어는 이후 6초)에 지나면 AI가 대신 진행합니다.

## 게임 요소

| 요소 | 설명 |
|---|---|
| 🎲 주사위 | 2개 굴림, **더블이면 한 번 더**, 3연속 더블은 무인도행. 굴리기 전 **홀/짝**을 고르면 그 쪽 확률 증가 |
| 🏠 건설 | 땅 → 별장 → 빌딩 → 호텔을 한 번에 (호텔은 한 바퀴 돈 뒤부터) |
| 🏛️ 랜드마크 | 호텔까지 지은 도시에 다시 오면 건설. **인수 불가**, 통행료 최고 |
| 💥 인수 | 상대 도시에서 통행료를 낸 뒤 투자금의 2배로 빼앗기 |
| 🏝️ 무인도 | 3턴 갇힘. 더블 / 100만 지불 / 탈출권으로 탈출 |
| ✈️ 세계여행 | 다음 턴에 원하는 칸으로 이동 |
| 🎉 축제 | 내 도시 하나의 통행료 2배 |
| 🤪 아무말 카드 | 25종 (일반·레어·전설 등급). 반사 거울, 통장 바꿔치기, 인생 체인지, 알람 5개 무시, 와이파이 끊김, 개명 신청, 비둘기 똥 등 |
| 🏛️ 국세청 | 보유 부동산 가치의 10% 납부 |
| 🏁 출발 | 지나가면 월급 300만, 도착하면 내 도시 1단계 무료 건설 |
| 🎮 돌발 미션 | 미니게임 5종 (통장 지키기 연타 · 라면 물 맞추기 · 엄마 심부름 기억력 · 화장실 눈치게임 · 더치페이 암산). S/A/B 상금, F 벌금. 암산·기억력은 서버가 같은 seed로 문제를 다시 만들어 채점 |
| 📰 속보 | 라운드가 바뀔 때 가끔 전원에게 영향 주는 돌발 뉴스 (비트코인 떡상, 비둘기 습격, 엄마 등장 등) |
| 🎉 다같이 미션 | 4라운드마다 모든 플레이어가 동시에 같은 미니게임 → 1등 +200만, 2등 +80만, 꼴찌 벌금 |
| 💰 잭팟 | 세금·벌금·충동구매 등 은행으로 간 돈이 쌓이고, 파티각 칸 도착 시 전부 획득 |
| 🎭 캐릭터 능력 | 삐약이 월급+50 · 토깽이 더블 변신 · 곰돌쓰 통행료+10% · 냥아치 통행료-10% · 개굴맨 감금 2턴 · 꿀꿀이 미션 상금 1.5배 · 뒤뚱이 건설비-10% · 유령씨 강탈 30% 방어 |
| 🤖 자동 모드 | 자동 굴림 / 풀오토 (AI가 모든 결정) |
| 👀 관전 모드 | 로비의 게임 중인 방에서 관전 버튼 → 실시간으로 구경하며 채팅·이모티콘으로 훈수 (`?watch=코드` 링크도 가능) |
| 🏆 명예의 전당 | 게임이 끝나면 사람 플레이어의 승리 수·판 수·최고 자산이 기록되고 로비에 TOP 10 표시 |
| 🎵 배경음악 | 이 게임을 위해 만든 8비트 루프 (로비/게임 곡 따로), Web Audio로 실시간 연주. 🎵 버튼으로 끄기 |
| 🏆 승리 | 전원 파산 · **트리플 독점** · **라인 독점** · **관광지 독점** · 30라운드 후 총자산 1위 |

## 폴더 구조

```
app/
  page.js, layout.js, globals.css
  api/rooms/route.js            방 만들기
  api/rooms/[code]/route.js     참가·나가기·봇·시작·액션·tick·재경기
components/
  GameApp.jsx                   세션, Realtime 구독, 로비/대기실
  GameView.jsx                  게임 화면, 연출 큐, 채팅·접속상태, tick 스케줄
lib/
  game/engine.js, board.js, bot.js, timing.js   서버·클라이언트 공용 게임 엔진
  server/rooms.js               Supabase RPC 쓰기 + 낙관적 잠금 (서버 전용)
  client/                       Supabase 브라우저 클라이언트, 세션, 효과음
  BoardScene.js                 Three.js 3D 보드
supabase/migrations/            DB 스키마 + RLS + Realtime + 게임 서버 RPC
supabase/seed.sql               로컬 개발용 비밀값 등록
test/sim.mjs                    봇 200판 규칙 검증 (`npm test`)
```
