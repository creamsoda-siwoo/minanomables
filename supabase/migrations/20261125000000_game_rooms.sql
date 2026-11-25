-- 다이스 월드 투어: 게임 방 테이블
-- 모든 쓰기는 Next.js API(서비스 롤 키)에서만 하고, 브라우저는 읽기 + Realtime 구독만 합니다.

create table if not exists public.game_rooms (
  code        text primary key,
  host        text not null,
  status      text not null default 'lobby' check (status in ('lobby', 'playing', 'ended')),
  players     jsonb not null default '[]'::jsonb,   -- 방 참가자 (id는 비밀 토큰의 해시)
  game        jsonb,                                -- 게임 엔진 상태 (서버가 직렬화)
  events      jsonb not null default '[]'::jsonb,   -- 마지막 액션의 연출 이벤트
  version     integer not null default 0,           -- 낙관적 잠금 + 클라이언트 동기화용
  deadline    timestamptz,                          -- 사람 플레이어 결정 제한 시각
  bot_at      timestamptz,                          -- 봇이 움직여도 되는 시각 (연출 시간 고려)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists game_rooms_status_updated_idx on public.game_rooms (status, updated_at desc);

alter table public.game_rooms enable row level security;

-- 누구나 읽기 가능 (방 목록 / 관전 / Realtime). insert/update/delete 정책이 없으므로 anon 키로는 쓰기 불가.
drop policy if exists "game_rooms are readable by everyone" on public.game_rooms;
create policy "game_rooms are readable by everyone"
  on public.game_rooms for select
  to anon, authenticated
  using (true);

-- Realtime(postgres_changes) 발행
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_rooms'
  ) then
    alter publication supabase_realtime add table public.game_rooms;
  end if;
end $$;
