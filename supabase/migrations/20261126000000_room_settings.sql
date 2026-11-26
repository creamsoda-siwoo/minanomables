-- 방 설정 (방 이름, 비공개, 라운드 수) 컬럼 + RPC 갱신
alter table public.game_rooms add column if not exists settings jsonb not null default '{}'::jsonb;

drop function if exists public.dwt_insert_room(text, text, text, jsonb);

create or replace function public.dwt_insert_room(p_secret text, p_code text, p_host text, p_players jsonb, p_settings jsonb)
returns public.game_rooms
language plpgsql
security definer
set search_path = ''
as $$
declare r public.game_rooms;
begin
  perform public.dwt_check_secret(p_secret);
  insert into public.game_rooms (code, host, status, players, settings)
  values (p_code, p_host, 'lobby', p_players, coalesce(p_settings, '{}'::jsonb))
  returning * into r;
  return r;
end $$;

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
    settings = case when p_patch ? 'settings' then p_patch->'settings' else settings end,
    game     = case when p_patch ? 'game' then nullif(p_patch->'game', 'null'::jsonb) else game end,
    events   = case when p_patch ? 'events' then p_patch->'events' else events end,
    deadline = case when p_patch ? 'deadline' then (p_patch->>'deadline')::timestamptz else deadline end,
    bot_at   = case when p_patch ? 'bot_at' then (p_patch->>'bot_at')::timestamptz else bot_at end,
    version  = version + 1,
    updated_at = now()
  where code = p_code and version = p_version
  returning * into r;
  return r;
end $$;

revoke all on function public.dwt_insert_room(text, text, text, jsonb, jsonb) from public;
grant execute on function public.dwt_insert_room(text, text, text, jsonb, jsonb) to anon, authenticated, service_role;
