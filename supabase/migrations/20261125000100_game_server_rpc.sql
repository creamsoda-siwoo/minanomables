-- 게임 서버 전용 쓰기 함수 (최소 권한)
-- service_role 키 대신, 게임 서버만 아는 비밀값(GAME_SERVER_SECRET)으로 game_rooms 테이블만 쓸 수 있게 합니다.
-- 같은 Supabase 프로젝트의 다른 테이블에는 접근할 수 없습니다.

create table if not exists public.game_server_secrets (
  hash text primary key,                 -- sha256(비밀값) 16진수
  created_at timestamptz not null default now()
);
alter table public.game_server_secrets enable row level security; -- 정책 없음 = anon/authenticated 접근 불가

create or replace function public.dwt_check_secret(p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_secret is null or not exists (
    select 1 from public.game_server_secrets
    where hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')
  ) then
    raise exception 'invalid game server secret' using errcode = '42501';
  end if;
end $$;

create or replace function public.dwt_insert_room(p_secret text, p_code text, p_host text, p_players jsonb)
returns public.game_rooms
language plpgsql
security definer
set search_path = ''
as $$
declare r public.game_rooms;
begin
  perform public.dwt_check_secret(p_secret);
  insert into public.game_rooms (code, host, status, players)
  values (p_code, p_host, 'lobby', p_players)
  returning * into r;
  return r;
end $$;

-- version이 일치할 때만 갱신 (낙관적 잠금). 불일치 시 null 반환.
create or replace function public.dwt_update_room(p_secret text, p_code text, p_version integer, p_patch jsonb)
returns public.game_rooms
language plpgsql
security definer
set search_path = ''
as $$
declare r public.game_rooms;
begin
  perform public.dwt_check_secret(p_secret);
  update public.game_rooms set
    host     = coalesce(p_patch->>'host', host),
    status   = coalesce(p_patch->>'status', status),
    players  = case when p_patch ? 'players' then p_patch->'players' else players end,
    game     = case when p_patch ? 'game' then nullif(p_patch->'game', 'null'::jsonb) else game end,
    events   = case when p_patch ? 'events' then p_patch->'events' else events end,
    deadline = case when p_patch ? 'deadline' then (p_patch->>'deadline')::timestamptz else deadline end,
    bot_at   = case when p_patch ? 'bot_at' then (p_patch->>'bot_at')::timestamptz else bot_at end,
    version  = version + 1,
    updated_at = now()
  where code = p_code and version = p_version
  returning * into r;
  return r;  -- 불일치면 모든 필드 null
end $$;

create or replace function public.dwt_delete_room(p_secret text, p_code text, p_version integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.dwt_check_secret(p_secret);
  delete from public.game_rooms where code = p_code and version = p_version;
end $$;

-- 하루 이상 지난 방 정리
create or replace function public.dwt_cleanup(p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.dwt_check_secret(p_secret);
  delete from public.game_rooms where updated_at < now() - interval '1 day';
end $$;

revoke all on function public.dwt_check_secret(text) from public, anon, authenticated;
revoke all on function public.dwt_insert_room(text, text, text, jsonb) from public;
revoke all on function public.dwt_update_room(text, text, integer, jsonb) from public;
revoke all on function public.dwt_delete_room(text, text, integer) from public;
revoke all on function public.dwt_cleanup(text) from public;
grant execute on function public.dwt_insert_room(text, text, text, jsonb) to anon, authenticated, service_role;
grant execute on function public.dwt_update_room(text, text, integer, jsonb) to anon, authenticated, service_role;
grant execute on function public.dwt_delete_room(text, text, integer) to anon, authenticated, service_role;
grant execute on function public.dwt_cleanup(text) to anon, authenticated, service_role;
