-- 명예의 전당: 플레이어별 전적 (봇 제외)
create table if not exists public.hall_of_fame (
  player_id   text primary key,              -- 공개 ID (비밀 토큰의 해시)
  name        text not null,
  char        text not null default 'chick',
  wins        integer not null default 0,
  games       integer not null default 0,
  best_assets integer not null default 0,
  updated_at  timestamptz not null default now()
);
create index if not exists hall_of_fame_rank_idx on public.hall_of_fame (wins desc, best_assets desc);

alter table public.hall_of_fame enable row level security;
drop policy if exists "hall_of_fame is readable by everyone" on public.hall_of_fame;
create policy "hall_of_fame is readable by everyone"
  on public.hall_of_fame for select to anon, authenticated using (true);

-- 게임 종료 시 전적 기록 (게임 서버 비밀값 필요)
-- p_entries: [{ "id": "...", "name": "...", "char": "...", "win": true, "assets": 1234 }]
create or replace function public.dwt_record_game(p_secret text, p_entries jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare e jsonb;
begin
  perform public.dwt_check_secret(p_secret);
  for e in select * from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) loop
    insert into public.hall_of_fame as h (player_id, name, char, wins, games, best_assets, updated_at)
    values (
      left(e->>'id', 64), left(coalesce(e->>'name', '?'), 20), left(coalesce(e->>'char', 'chick'), 16),
      case when (e->>'win')::boolean then 1 else 0 end, 1, greatest(0, coalesce((e->>'assets')::integer, 0)), now()
    )
    on conflict (player_id) do update set
      name = excluded.name,
      char = excluded.char,
      wins = h.wins + excluded.wins,
      games = h.games + 1,
      best_assets = greatest(h.best_assets, excluded.best_assets),
      updated_at = now();
  end loop;
end $$;

revoke all on function public.dwt_record_game(text, jsonb) from public;
grant execute on function public.dwt_record_game(text, jsonb) to anon, authenticated, service_role;
