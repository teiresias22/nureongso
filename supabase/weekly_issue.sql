-- ==== 주간 이슈 ====
-- 사이트의 /issue·홈 한 줄·사이트맵이 이 표에서 읽는다(web/src/lib/issue.ts). 원고는 저장소의 issues/*.md 이고,
-- master 에 push 하면 .github/workflows/issues.yml 이 이 파일을 적용한 뒤 collector/issues.py 로 표에 올린다.
-- 그래서 새 호를 내거나 한 호를 고칠 때 사이트를 다시 배포하지 않는다.
-- 몇 번을 다시 돌려도 같은 결과가 되게 쓴다(워크플로가 매번 돈다). schema.sql 과 따로 둔 이유도 그것이다.

create table if not exists weekly_issue (
  slug        text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),   -- 주소 /issue/<slug>. 파일 이름과 같다
  title       text not null check (length(title) > 0),
  issue_date  date not null,                      -- 발행일. 최신 호는 이것으로 고른다
  period      text not null default '',           -- 다루는 기간(예: 12월 6일 ~ 12월 12일)
  summary     text not null default '',
  body        text not null,                      -- 마크다운 원문. 화면은 web/src/lib/issue-md.ts 가 읽는다
  status      text not null default 'published' check (status in ('draft', 'published')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists weekly_issue_date_idx on weekly_issue (issue_date desc, slug desc) where status = 'published';

-- 정정 이력. 행이 새로 생기거나 내용이 바뀔 때마다 한 줄. source 는 워크플로가 적는 커밋(set_config('app.issue_source')).
create table if not exists weekly_issue_revision (
  id          bigserial primary key,
  slug        text not null references weekly_issue (slug) on delete cascade,
  title       text not null,
  issue_date  date not null,
  period      text not null,
  summary     text not null,
  body        text not null,
  status      text not null,
  source      text,
  changed_at  timestamptz not null default now()
);
create index if not exists weekly_issue_revision_slug_idx on weekly_issue_revision (slug, changed_at desc);

create or replace function weekly_issue_log() returns trigger
language plpgsql as $$
begin
  insert into weekly_issue_revision (slug, title, issue_date, period, summary, body, status, source)
  values (new.slug, new.title, new.issue_date, new.period, new.summary, new.body, new.status,
          nullif(current_setting('app.issue_source', true), ''));
  return new;
end $$;

drop trigger if exists weekly_issue_log on weekly_issue;
create trigger weekly_issue_log
  after insert or update of title, issue_date, period, summary, body, status on weekly_issue
  for each row execute function weekly_issue_log();

-- 표에서 직접(Table Editor·SQL) 고쳐도 updated_at 이 따라온다. 워크플로의 upsert 는 이미 now() 를 넣는다.
create or replace function weekly_issue_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists weekly_issue_touch on weekly_issue;
create trigger weekly_issue_touch
  before update of title, issue_date, period, summary, body, status on weekly_issue
  for each row execute function weekly_issue_touch();

-- 표가 바뀌면 사이트 캐시를 바로 비운다. 사이트는 이 표를 캐시 태그 issues 로 읽으므로(web/src/lib/issue.ts),
-- Vercel API 로 그 태그를 무효화하면 다음 방문 때 새 내용으로 다시 그린다 — 워크플로로 올리든 표에 직접 넣든 같다.
-- 사이트 주소로 부르지 않고 api.vercel.com 을 부르는 이유: 사이트는 Vercel 봇 보호(challenge)가 켜져 있어 DB 의 요청이 막힌다.
-- 토큰은 Supabase Vault 의 vercel_cache_token 에 둔다(issues/README.md '바로 반영하기'). 없으면 아무것도 하지 않고,
-- 그때 각 호·목록은 최대 5분, 홈 한 줄은 최대 하루 뒤 바뀐다. pg_net 은 비동기라 쓰기를 기다리게 하지 않는다.
create extension if not exists pg_net;

create or replace function weekly_issue_purge() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  tok text;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'vercel_cache_token' limit 1;
  if coalesce(tok, '') = '' then
    return null;
  end if;
  perform net.http_post(
    url := 'https://api.vercel.com/v1/edge-cache/invalidate-by-tags'
           '?projectIdOrName=prj_EeUCvhIaQ4Fs4t721E8K71JFabAQ&teamId=team_Qq7Sh6xI8ifTkXkzsXhUUBjR',
    body := jsonb_build_object('tags', jsonb_build_array('issues'), 'target', 'production'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Content-Type', 'application/json')
  );
  return null;
exception when others then
  -- 캐시 비우기가 실패해도 표 쓰기는 살린다. 결과는 net._http_response 에 남는다.
  raise warning 'weekly_issue_purge: %', sqlerrm;
  return null;
end $$;
revoke all on function weekly_issue_purge() from public, anon, authenticated;

drop trigger if exists weekly_issue_purge on weekly_issue;
create trigger weekly_issue_purge
  after insert or update or delete on weekly_issue
  for each statement execute function weekly_issue_purge();

-- 공개 키(anon)는 발행된 호만 읽는다. 초안·이력은 못 읽고, 아무것도 쓰지 못한다.
alter table weekly_issue enable row level security;
alter table weekly_issue_revision enable row level security;
revoke all on weekly_issue, weekly_issue_revision from anon, authenticated;
grant select on weekly_issue to anon, authenticated;
drop policy if exists weekly_issue_public on weekly_issue;
create policy weekly_issue_public on weekly_issue for select to anon, authenticated using (status = 'published');
