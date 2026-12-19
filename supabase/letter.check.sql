-- 주간 이슈 뉴스레터 구독 표·함수 점검. begin … rollback 안에서만 돈다 — 남는 것이 없다.
-- 실행 방법은 subscription.check.sql 과 같다(파일 이름만 letter.check.sql).
-- schema.sql 의 '주간 이슈 뉴스레터: 구독'·'발송 기록' 덩어리를 적용한 뒤에만 돈다(weekly_issue.sql 도).
begin;

-- 1) anon(공개 키)은 표를 읽지도 쓰지도, 함수를 부르지도 못한다
insert into letter_subscriber (email) values ('check-rls@example.com');
set local role anon;
do $$
declare n int;
begin
  begin
    select count(*) into n from letter_subscriber;
  exception when insufficient_privilege then n := 0;
  end;
  assert n = 0, 'anon 이 letter_subscriber 를 읽었다';
  begin
    insert into letter_subscriber (email) values ('anon@example.com');
    raise exception 'anon 이 letter_subscriber 에 썼다';
  exception when insufficient_privilege then null;
  end;
  begin
    perform letter_request('anon@example.com');
    raise exception 'anon 이 letter_request() 를 불렀다';
  exception when insufficient_privilege then null;
  end;
  begin
    perform letter_confirm('00000000-0000-0000-0000-000000000000');
    raise exception 'anon 이 letter_confirm() 을 불렀다';
  exception when insufficient_privilege then null;
  end;
  begin
    perform letter_stop('00000000-0000-0000-0000-000000000000');
    raise exception 'anon 이 letter_stop() 을 불렀다';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 2) 신청·중복·확인·해지·정리
do $$
declare t1 uuid; t2 uuid; t3 uuid; old uuid;
begin
  t1 := letter_request('  Check-New@Example.com ');
  assert t1 is not null, '새 주소에 토큰이 없다';
  assert (select email from letter_subscriber where token = t1) = 'check-new@example.com', '주소를 소문자·공백 제거로 두지 않았다';
  t2 := letter_request('check-new@example.com');
  assert t2 is null, '10분 안에 확인 메일을 또 보낸다';
  update letter_subscriber set confirm_sent_at = now() - interval '11 minutes' where token = t1;
  t3 := letter_request('check-new@example.com');
  assert t3 = t1, '10분 뒤 다시 보낼 때 토큰이 바뀌었다';

  assert letter_confirm(t1), '확인이 안 된다';
  assert letter_confirm(t1), '두 번째 확인이 false 다';
  update letter_subscriber set confirm_sent_at = now() - interval '11 minutes' where token = t1;
  assert letter_request('check-new@example.com') is null, '확인된 주소에 확인 메일을 또 보낸다';

  assert not letter_confirm('00000000-0000-0000-0000-000000000000'), '없는 토큰이 확인됐다';

  assert letter_stop(t1), '해지가 false 다';
  assert not exists (select 1 from letter_subscriber where token = t1), '해지 후 행이 남았다';
  assert not letter_stop(t1), '두 번째 해지가 true 다';

  -- 7일 지난 미확인 신청은 다음 신청 때 지워진다. 확인 링크도 7일이 지나면 끊긴다.
  insert into letter_subscriber (email, created_at, confirm_sent_at)
  values ('check-old@example.com', now() - interval '8 days', now() - interval '8 days')
  returning token into old;
  assert not letter_confirm(old), '7일 지난 링크로 확인됐다';
  perform letter_request('check-other@example.com');
  assert not exists (select 1 from letter_subscriber where token = old), '7일 지난 미확인 신청이 남았다';
end $$;

-- 3) 발송 기록(letter_log): anon 은 못 읽고 못 쓴다. 같은 (구독자, 호)는 한 줄뿐이고, 해지하면 같이 지워진다
insert into weekly_issue (slug, title, issue_date, body, status) values ('zz-check', 'check', '2000-01-01', 'x', 'draft');
do $$
declare t uuid; sid bigint; n int;
begin
  insert into letter_subscriber (email, confirmed_at) values ('check-log@example.com', now()) returning token, id into t, sid;
  insert into letter_log (subscriber_id, slug) values (sid, 'zz-check');
  insert into letter_log (subscriber_id, slug) values (sid, 'zz-check') on conflict do nothing;
  assert (select count(*) from letter_log where subscriber_id = sid) = 1, '같은 호 기록이 두 줄';
  assert letter_stop(t), '해지가 false 다';
  assert not exists (select 1 from letter_log where subscriber_id = sid), '해지 후 발송 기록이 남았다';
end $$;
set local role anon;
do $$
declare n int;
begin
  begin
    select count(*) into n from letter_log;
    raise exception 'anon 이 letter_log 를 읽었다';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into letter_log (subscriber_id, slug) values (1, 'zz-check');
    raise exception 'anon 이 letter_log 에 썼다';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
