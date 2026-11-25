-- 로컬 개발용 게임 서버 비밀값: "local-dev-secret"  (.env.local 의 GAME_SERVER_SECRET 과 같아야 함)
-- 운영 프로젝트에서는 절대 이 값을 쓰지 말고, 임의의 긴 값을 만들어 그 sha256 해시를 넣으세요.
insert into public.game_server_secrets (hash)
values (encode(sha256(convert_to('local-dev-secret', 'UTF8')), 'hex'))
on conflict do nothing;
