-- 누렁소검은소 schema
-- Supabase SQL Editor 에 통째로 붙여넣고 실행.

-- 의원 (역대 전체, MONA/NAAS 코드가 고유키)
create table if not exists member (
  code          text primary key,          -- MONA_CD / NAAS_CD
  name          text not null,
  name_hanja    text,
  birth         text,
  sex           text,
  party         text,                      -- 최신 정당
  district      text,                      -- 최신 지역구
  elect_type    text,                      -- 지역구 / 비례대표
  terms         text,                      -- "제21대, 제22대"
  term_count    text,                      -- 초선 / 재선 ...
  committees    text,
  photo_url     text,
  tel           text,
  email         text,
  homepage      text,
  office        text not null default '국회의원',   -- 국회의원 / 시도지사 / 교육감 ...
  is_incumbent  boolean not null default false,
  updated_at    timestamptz not null default now()
);
create index if not exists member_office_idx on member (office) where is_incumbent;
create index if not exists member_name_idx on member (name);
create index if not exists member_incumbent_idx on member (is_incumbent) where is_incumbent;

-- 법률안. 의원 발의(nzmimeepazxkubdpn) + 위원장·정부 법률안(TVBPMBILL11).
-- 위원장·정부안은 bill_sponsor 가 없어 의원별 집계(member_stats·member_bill)에 끼지 않는다.
create table if not exists bill (
  bill_id       text primary key,
  age           int not null,
  bill_no       text,
  name          text not null,
  committee     text,
  proposed_at   date,
  proc_result   text,                      -- 원안가결 / 수정가결 / 폐기 / null(계류)
  proc_dt       date,
  proposer      text,                      -- "홍길동의원 등 10인"
  detail_link   text,
  summary       text,                      -- 제안이유·주요내용 (BPMBILLSUMMARY 원문)
  alt_bill_id   text,                      -- 대안반영폐기면 그 내용을 담은 위원장 대안 (ingest.link_alternatives)
  updated_at    timestamptz not null default now()
);
alter table bill add column if not exists alt_bill_id text;
-- 정부 이송일·공포일 (열린국회정보 BILLINFODETAIL, ingest.ingest_promulgation). 가결인데 공포일이 없으면
-- 공포 기한 안이거나 재의 요구된 것이다. 판정은 공포일이 있어야 완료로 센다(judge.py law_passed, 결정 B).
alter table bill add column if not exists gvrn_trsf_dt date;
alter table bill add column if not exists prom_dt date;
create index if not exists bill_age_idx on bill (age);
-- 대안 페이지의 '이 대안에 반영된 법안' 목록
create index if not exists bill_alt_idx on bill (alt_bill_id) where alt_bill_id is not null;
create index if not exists bill_proposed_idx on bill (proposed_at desc);

-- 발의 / 공동발의
create table if not exists bill_sponsor (
  bill_id     text not null references bill(bill_id) on delete cascade,
  member_code text not null,
  role        text not null check (role in ('rep','co')),
  primary key (bill_id, member_code, role)
);
create index if not exists bill_sponsor_member_idx on bill_sponsor (member_code, role);
drop index if exists bill_sponsor_bill_idx;  -- 기본키 (bill_id, …) 가 같은 일을 한다

-- bill_sponsor.member_code 에는 외래키가 없어(수집 순서 때문) PostgREST 가 member 를
-- 임베드하지 못한다. 법안 상세의 발의자 목록이 비지 않도록 조인 뷰를 둔다.
create or replace view bill_sponsor_member
with (security_invoker = true) as
select s.bill_id, s.role, m.code, m.name, m.party, m.district, m.office, m.is_incumbent
from bill_sponsor s join member m on m.code = s.member_code;
grant select on bill_sponsor_member to anon, authenticated;

-- 본회의 표결 (의원 x 의안)
create table if not exists vote (
  bill_id     text not null,
  member_code text not null,
  result      text not null,               -- 찬성 / 반대 / 기권 / 불참
  voted_at    timestamptz,
  primary key (bill_id, member_code)
);
create index if not exists vote_member_idx on vote (member_code);

-- 법안 상세의 정당별 표결. vote.member_code 에도 외래키가 없어 임베드가 안 된다. 예전엔 표결을
-- 받은 뒤 의원 300명을 .in() 으로 한 번 더 물었다(왕복 두 번). 명부에 없는 표도 세야 해서 left join.
create or replace view vote_member
with (security_invoker = true) as
select v.bill_id, v.member_code, v.result, m.name, m.party
from vote v left join member m on m.code = v.member_code;
grant select on vote_member to anon, authenticated;

-- 본회의 표결에 부쳐진 의안 (집계)
create table if not exists plenary_bill (
  bill_id     text primary key,
  age         int not null,
  bill_no     text,
  name        text,
  committee   text,
  proc_dt     date,
  proc_result text,
  yes_cnt     int, no_cnt int, blank_cnt int, vote_cnt int, member_cnt int
);

-- 선관위 선거 목록 (getCommonSgCodeList). sg_id = 선거일 YYYYMMDD.
create table if not exists election (
  sg_id       text not null,
  sg_typecode text not null,
  name        text,
  vote_date   date,
  office      text,
  primary key (sg_id, sg_typecode)
);

-- 선거종류코드. data.nec.go.kr LOD 전수 대조로 확인.
-- has_pledge_api = 선거공약서 제출 대상이라 공약이 API 로 내려오는 직위.
create table if not exists sg_type (
  code   text primary key,
  office text not null,
  has_pledge_api boolean not null default false
);
insert into sg_type (code, office, has_pledge_api) values
  ('1','대통령',true), ('2','국회의원',false), ('3','시도지사',true),
  ('4','구시군의장',true), ('5','시도의원',false), ('6','구시군의원',false),
  ('7','국회의원비례대표',false), ('8','시도의원비례대표',false),
  ('9','구시군의원비례대표',false), ('10','교육의원',false), ('11','교육감',true)
on conflict (code) do update
  set office = excluded.office, has_pledge_api = excluded.has_pledge_api;

-- 출마 이력 (선관위 당선인/후보자 API)
create table if not exists candidacy (
  id            bigserial primary key,
  member_code   text references member(code) on delete cascade,
  election_id   text,                      -- sgId
  sg_typecode   text,
  office        text,
  huboid        text,                      -- 선관위 후보자 고유키
  election_name text,
  district      text,                      -- sggName
  sd_name       text,
  wiw_name      text,
  party         text,
  name          text,
  birth         text,
  giho          text,
  votes         bigint,
  vote_rate     numeric,
  job           text,
  edu           text,
  career        text,
  elected       boolean
);
create index if not exists candidacy_member_idx on candidacy (member_code);
-- 의원 페이지의 같은 선거구 경쟁자 조회(선거 + 지역). 선거 하나에 후보 수백 명이라
-- election_id 만으로는 778행을 읽고 14행을 남겼다(13ms → 0.07ms, 실측).
create index if not exists candidacy_race_idx on candidacy (election_id, district);
create unique index if not exists candidacy_nec_key
  on candidacy (election_id, sg_typecode, huboid);   -- 부분 인덱스면 ON CONFLICT 가 추론 못 한다

-- 공약 (Phase 3)
create table if not exists pledge_doc (
  id          bigserial primary key,
  member_code text references member(code) on delete cascade,
  election_id text,
  kind        text not null default '선거공보',  -- 공약서 | 선거공보
  pdf_url     text,
  raw_text    text,
  parsed_at   timestamptz
);
create unique index if not exists pledge_doc_key
  on pledge_doc (member_code, election_id, kind);

create table if not exists pledge (
  id          bigserial primary key,
  doc_id      bigint references pledge_doc(id) on delete cascade,
  member_code text references member(code) on delete cascade,
  election_id text,
  order_no    int,
  title       text not null,
  body        text,
  category    text,                      -- 주제 (교통·복지 ...)
  source      text,                      -- 공약서 | 선거공보
  -- 무엇을 보면 이행을 확인할 수 있는가. 주제가 아니라 '확인 수단'.
  -- 한국 공약은 한 항목에 여러 수단을 묶어서 배열이어야 한다.
  kinds       text[]                     -- 입법 | 예산사업 | 조례제도 | 선언 | 기타
);
drop index if exists pledge_member_idx;  -- pledge_source_idx (member_code, source) 가 같은 일을 한다
create index if not exists pledge_source_idx on pledge (member_code, source);
drop index if exists pledge_kinds_idx;  -- 한 번도 쓰이지 않았다(idx_scan 0). classify 쓰기만 무겁게 했다

-- 이행 판정 (Phase 4)
create table if not exists pledge_status (
  pledge_id   bigint primary key references pledge(id) on delete cascade,
  status      text not null check (status in ('완료','진행','미착수','판단불가')),
  confidence  numeric,
  decided_by  text not null default 'auto' check (decided_by in ('auto','reviewer')),
  note        text,
  updated_at  timestamptz not null default now()
);

create table if not exists pledge_evidence (
  id         bigserial primary key,
  pledge_id  bigint references pledge(id) on delete cascade,
  kind       text not null check (kind in ('bill','ordin','bid','news','budget','manual')),
  ref_id     text,
  url        text,
  summary    text,
  score      numeric
);
drop index if exists pledge_evidence_pledge_idx;  -- pledge_evidence_key (pledge_id, …) 가 같은 일을 한다
create unique index if not exists pledge_evidence_key
  on pledge_evidence (pledge_id, kind, ref_id);

-- 선거공보 원문 PDF 주소만 밖으로 낸다.
--
-- pledge_doc 의 raw_text 에는 공보 PDF 를 통째로 뽑은 글이 들어 있다. 공보 자체는 공개
-- 자료지만 우리 대역폭으로 퍼줄 이유는 없어서, anon 에는 아래 다섯 칸만 칸 단위로 연다.
--
-- 전에는 security_invoker 없이(소유자 권한) 돌려 RLS 를 지나갔다. 그런데 Supabase 기본 권한이
-- anon 에 뷰 INSERT·UPDATE·DELETE 까지 주고, 단순 뷰는 저절로 쓰기가 되고, 소유자 postgres 는
-- RLS 를 우회한다 — anon 키로 이 뷰에 PATCH·DELETE 하면 pledge_doc 이 바뀌었다
-- (2026-10-15 Supabase lint 0010 으로 발견). 이제 다른 뷰처럼 invoker 로 돌고 쓰기 권한은 거둔다.
create or replace view pledge_doc_link
with (security_invoker = true) as
select id, member_code, election_id, kind, pdf_url
from pledge_doc where pdf_url is not null;
revoke all on pledge_doc, pledge_doc_link from anon, authenticated;
grant select (id, member_code, election_id, kind, pdf_url) on pledge_doc to anon, authenticated;
grant select on pledge_doc_link to anon, authenticated;
drop policy if exists pdf_link_read on pledge_doc;
create policy pdf_link_read on pledge_doc for select using (pdf_url is not null);

-- 자치법규(조례·규칙). 조례제도형 공약의 근거다 — 법안이 입법형의 근거인 것과 같다.
-- 전국 것을 통째로 받되 취임일 이후만 받는다. 전 기간을 받으면 40만 행이지만
-- 임기 중 제·개정만 그 사람의 실적이고, 그건 4년에 20만 행 남짓이다.
create table if not exists ordinance (
  id            text primary key,       -- 자치법규일련번호 (본문 주소의 키)
  ordin_id      text,                   -- 자치법규ID (개정돼도 유지되는 식별자)
  name          text not null,
  org           text,                   -- 지자체기관명 '서울특별시 강남구'
  kind          text,                   -- 조례 / 규칙
  rr_kind       text,                   -- 제정 / 일부개정 / 전부개정 / 폐지
  effective_at  text,                   -- YYYYMMDD
  announced_at  text,
  url           text
);
create index if not exists ordinance_org_idx on ordinance (org);
-- 공약 제목과 조례명을 유사도로 맞춘다. 이름이 짧고 문어체라 법안보다 잘 맞는다.
create index if not exists ordinance_name_trgm on ordinance using gin (name gin_trgm_ops);

-- 나라장터 공사 입찰공고. 예산사업형 공약의 근거다.
--
-- 발주는 '그 사업이 진행됐다' 는 사실이지 '이 사람이 해냈다' 가 아니다. 국회의원에게는
-- 예산 편성권이 없고, 단체장 공약도 전임자가 이미 추진하던 사업일 수 있다. 그래서
-- 화면 문구는 '사업 진행 상태' 이고, 판정에서 이 근거는 '완료' 를 만들지 않는다.
--
-- 예산 1억 이상, 우리가 다루는 지자체 발주만 담는다. 하한 없이 전국을 다 받으면
-- 4년에 27만 행이다 (실측 추산). budget_biz 를 163MB 때문에 뺀 적이 있어 미리 자른다.
create table if not exists bid_notice (
  id          text primary key,      -- 공고번호-차수
  name        text not null,         -- 공고명
  org         text,                  -- 이 사업의 주인으로 본 지자체 (수요/공고 중 하나)
  demand_org  text,                  -- 수요기관
  notice_org  text,                  -- 공고기관
  notice_at   date,
  budget      bigint,                -- 예산금액(원)
  region      text,                  -- 공사현장 지역
  url         text                   -- 나라장터 공고 원문
);
create index if not exists bid_notice_org_idx on bid_notice (org);
create index if not exists bid_notice_name_trgm on bid_notice using gin (name gin_trgm_ops);

-- 우리 지자체의 설계용역 공고(나라장터 용역 중 이름에 '설계', bid.py design). 공사의 앞 단계 —
-- 임기 첫해 공사가 전임자 때 설계된 사업인지 세는 데만 쓴다(판정 계획 결정 J). 판정·화면은 읽지 않아
-- 공개 읽기 정책을 두지 않는다(RLS 만 켜 anon 은 못 읽는다).
create table if not exists bid_design (
  id          text primary key,      -- 공고번호-차수
  name        text not null,
  org         text,                  -- 주인으로 본 지자체 (bid_notice 와 같은 규칙)
  demand_org  text,
  notice_org  text,
  notice_at   date,
  budget      bigint,                -- 배정예산(원), 없으면 추정가격
  url         text,
  created_at  timestamptz not null default now()
);
create index if not exists bid_design_org_idx on bid_design (org, notice_at);
create index if not exists bid_design_name_trgm on bid_design using gin (name gin_trgm_ops);
alter table bid_design enable row level security;
revoke insert, update, delete on bid_design from anon, authenticated;

-- 같은 공사의 첫 공고만 남긴 표. 아래 bid_notice_uniq·member_district_bid 가 여기서 읽는다.
-- 예전에는 두 뷰가 요청마다 공고 2.8만 건 전체를 distinct on 으로 정렬했다(인물 페이지를 열 때마다,
-- 정렬이 메모리를 넘쳐 임시 파일까지 썼다). 2026-09-27 Disk IO Budget 이 바닥났을 때 원인 중 하나.
-- 공고는 bid.py 만 바꾸므로 그 수집이 끝날 때 refresh 한다(bid.refresh_first).
create materialized view if not exists bid_notice_first as
select distinct on (org, name, budget)
       id, name, org, budget, notice_at, region, url
from bid_notice
order by org, name, budget, notice_at;
create unique index if not exists bid_notice_first_id on bid_notice_first (id);   -- refresh concurrently 에 필요
create index if not exists bid_notice_first_org on bid_notice_first (org, notice_at);
create index if not exists bid_notice_first_region on bid_notice_first (region, notice_at);
grant select on bid_notice_first to anon, authenticated;

-- 국회의원 지역구 → 공사현장 지역. bid.py link 가 채운다.
--
-- 지역구는 시군구보다 작거나(강남구갑/을/병) 여러 시군구를 묶는다(춘천시철원군
-- 화천군양구군). 공사현장은 시군구까지만 나오므로 시군구 단위로 잇는다.
--
-- **이 표로는 귀속을 말할 수 없다.** 한 시군구를 둘 이상이 나눠 갖는 의원이
-- 253명 중 168명(66%)이다. 수원시 공사 하나가 수원 의원 5명에게 똑같이 붙는다.
-- 그래서 이행 판정에는 쓰지 않고 '그 지역에서 무엇이 발주됐나' 만 보여준다.
create table if not exists member_sigungu (
  member_code text not null references member(code) on delete cascade,
  region      text not null,
  primary key (member_code, region)
);

-- 지역구별 발주 공사. 화면은 이 뷰를 member_code 로만 읽는다.
--
-- 같은 공사가 여러 번 공고된다. 차수가 올라가는 변경공고(000/001/002)와, 유찰 뒤
-- 번호까지 새로 받는 재공고가 있다. 27,384행 중 3,731행(14%)이 이렇게 겹친다 —
-- 화면에 그대로 내면 백석국민체육센터가 두 줄로 보인다. 기관·공고명·금액이 같으면
-- 한 공사로 보고 **처음 공고된 날**만 남긴다.
create or replace view member_district_bid
with (security_invoker = true) as
select s.member_code, b.id, b.name, b.org, b.budget, b.notice_at, b.region, b.url
from member_sigungu s
join bid_notice_first b on b.region = s.region;
grant select on member_district_bid to anon, authenticated;

-- 국회의원 재산공개. asset.py 가 국회공보 재산공개 호(號) PDF 에서 뽑는다.
--
-- 선거공보의 재산신고는 공직선거법 제49조제12항에 따라 선거가 끝나면 비공개가 되고,
-- 공보에 실은 후보도 5~12% 뿐이다. 이것은 공직자윤리법 제10조의 정기 공개라
-- 내려가지 않고 전원이 실린다. 금액 단위는 원문 그대로 천원이다.
--
-- kind: 정기(3월 정기변동) | 최초·재등록(총선 뒤 8월 신규등록) | 퇴직.
-- 최초·재등록은 원문에 종전가액이 없어 total_prev_k 등이 null 이다.
-- member_code 는 이름 + 그 대수 재직 여부로 붙인다. 동명이인이면 비워 둔다.
create table if not exists asset_report (
  pdf_id       bigint not null,            -- 국회공보 호 번호, 관보는 절(목차) 번호
  source       text not null default '국회공보', -- 국회공보 | 관보
  seq          int not null,               -- 호 안에서 의원 순서
  member_code  text references member(code) on delete set null,
  name         text not null,
  position     text,                       -- 국회의원 / 국회의장 / (전)국회의원 ...
  kind         text not null,
  age          int,                        -- 대수
  notice_date  date not null,
  issue        text,                       -- '국회공보 제2025-51호(정기재산공개)'
  page         int,                        -- PDF 쪽 (공보 하단 쪽번호와 다르다)
  source_url   text,
  total_prev_k bigint,
  total_inc_k  bigint,
  total_dec_k  bigint,
  total_now_k  bigint not null,
  breakdown    jsonb,                      -- {재산 종류: 현재가액}. 채무는 양수로 들어 있다
  refused      text[],                     -- 고지거부한 가족 관계 (장남, 모 ...)
  -- 비교 집단. 국회공보는 호 하나(pdf_id), 관보는 '그해 정기공개의 같은 직위 전원'
  -- ('관보:2026:정기:구시군의장'). 관보는 시도별로 절이 갈리고 한 절에 부지사·국장까지
  -- 섞여 있어 절 단위로 세면 비교가 안 된다. 수시 공개(최초·퇴직)는 몇 명뿐이라 비운다.
  peer         text,
  primary key (pdf_id, seq)
);
create index if not exists asset_report_member_idx on asset_report (member_code, notice_date);

-- 관보에서 받아 본 절. 단체장이 한 명도 없는 절(수시 공개의 대부분)도 적어 두어 다시 받지 않는다.
-- 화면이 읽지 않는 수집 장부라 공개 읽기 권한을 주지 않는다.
create table if not exists gwanbo_seen (
  pdf_id  bigint primary key,
  title   text,
  rows    int not null,
  seen_at timestamptz not null default now()
);
alter table gwanbo_seen enable row level security;

-- 비교 집단(peer)마다 재산의 평균·중간값. 의원 페이지 순재산 막대 옆 비교 눈금에 쓴다.
-- 퇴직 신고는 뺀다(그 호의 '지금 의원' 이 아니다). 둘 다 싣는 이유: 평균은 재산이 아주 많은
-- 몇 명(2026년 최대 1,257억)이 끌어올려 중간값의 두 배 가까이 된다(2026년 35.0억 대 17.8억).
-- 행이 2,382개라 화면에서 받아 세면 PostgREST 1000행 상한에 잘린다. 그래서 SQL 에서 센다.
create or replace view asset_issue_stats
with (security_invoker = true) as
select peer,
       count(*)::int as n,
       round(avg(total_now_k))::bigint as mean_k,
       round((percentile_cont(0.5) within group (order by total_now_k))::numeric)::bigint as median_k,
       max(total_now_k) as max_k
from asset_report
where kind <> '퇴직' and peer is not null
group by peer;
grant select on asset_issue_stats to anon, authenticated;

-- 본회의 출결 누적. ingest.py attendance 가 최신 회기 엑셀 하나로 통째로 바꾼다.
--
-- 표결 기록(vote)의 '불참' 과 다르다. 표결은 표결마다, 이것은 본회의 회의일마다 세고,
-- 결석을 사유로 가른다 — 청가(미리 허가), 출장(공무), 결석신고서(사유 신고), 결석(무단).
-- 회의일수 = 출석 + 결석 + 청가 + 출장 + 결석신고서 (실측 22대 299명 전원 성립).
-- 의원 코드 없이 이름·정당만 와서 이름으로 붙인다. 못 붙으면 member_code 가 비어 있다.
create table if not exists attendance (
  age            int  not null,
  name           text not null,                 -- 원문 그대로 ('朴芝源' 처럼 한자일 수 있다)
  party          text,
  member_code    text references member(code) on delete set null,
  session_no     int  not null,                 -- 어느 회기까지의 누적인가
  as_of          date,                          -- 그 회기 마지막 본회의
  days           int  not null,
  present        int, absent int, leave int, trip int, absence_report int,
  source_url     text,
  primary key (age, name)
);
create index if not exists attendance_member_idx on attendance (member_code);

-- 겸직 결정 내역 (국회법 제29조). ingest.py sidejobs 가 통째로 바꾼다.
-- decision 은 원문, decision_kind 는 화면이 가르는 셋: 허용 | 불가 | 사직권고.
create table if not exists member_sidejob (
  id            bigserial primary key,
  age           int  not null,
  year          text,
  opened_at     date,                           -- 공개일. 원문은 '2021.2.22.' 와 '2024-09-20' 이 섞였다
  name          text not null,
  member_code   text references member(code) on delete set null,
  org           text,
  position      text,
  decision      text,
  decision_kind text
);
create index if not exists member_sidejob_member_idx on member_sidejob (member_code);

-- 국회의원 직무상 국외활동 신고 (국회의원윤리실천규범). 열린국회정보가 신고 내역을 공개한다.
-- 원문 한 줄에 함께 간 의원이 쉼표로 나열돼 와서 사람마다 한 줄로 편다.
create table if not exists member_trip (
  id           bigserial primary key,
  age          int  not null,
  name         text not null,
  member_code  text references member(code) on delete set null,
  companions   text,                             -- 원문 이름 목록 그대로(함께 간 의원)
  destination  text,
  purpose      text,
  period       text,                             -- 원문 일정 ('2021. 4.11~ 4.13')
  start_on     date,
  end_on       date,
  funder       text,                             -- 경비 지원 기관 원문 ('자비', '외교부(국가기관)' …)
  reported     boolean                           -- 결과보고서 제출 여부
);
create index if not exists member_trip_member_idx on member_trip (member_code);

-- 국회의원 연구단체 (열린국회정보 등록현황). 단체 한 줄에 대표·연구책임·구성의원이
-- '이름(정당), 이름(정당)' 목록으로 와서 의원마다 한 줄로 편다. role: 대표 | 연구책임 | 구성
create table if not exists member_research (
  id           bigserial primary key,
  age          int  not null,
  group_name   text not null,
  topic        text,                             -- 분야 ('정치·행정', '경제·산업' …)
  objective    text,                             -- 연구목적 원문
  role         text not null,
  name         text not null,
  party        text,                             -- 등록 당시 원문의 정당
  member_code  text references member(code) on delete set null,
  member_cnt   text,                             -- '16명 : 더불어민주당 14, 국민의힘 2'
  link_url     text
);
create index if not exists member_research_member_idx on member_research (member_code);

-- 국회의원 소규모 연구용역 결과보고서. 의원실 예산으로 발주한 연구·
-- 여론조사의 결과물 목록이다. **금액은 공개되지 않는다.** 여러 의원이 함께 발주하면 한 줄에
-- 이름이 여럿('김용민, 김영호 의원') 와서 사람마다 편다. requesters 는 원문 그대로.
create table if not exists member_study (
  id           bigserial primary key,
  age          int  not null,
  year         int,
  quarter      int,
  title        text not null,
  kind         text,                             -- 정책연구 | 여론조사 | 입법연구 | 번역 …
  requesters   text,
  name         text not null,
  member_code  text references member(code) on delete set null,
  file_id      bigint
);
create index if not exists member_study_member_idx on member_study (member_code);

-- 국회의원 보좌진(보좌관·비서관·비서). 현역 의원 인적사항 API 는 지금의 명단만 주므로
-- ingest.py staff 가 매일 받아 바뀐 것만 적는다. 한 줄이 '그 자리에 있던 한 기간' 이다.
-- joined_on·left_on 은 명단에 처음·마지막으로 보인 날이고 실제 임용·면직일이 아니다.
-- joined_on 이 비었으면 수집을 시작하기 전부터 있던 사람이다.
create table if not exists member_staff (
  id           bigserial primary key,
  member_code  text not null references member(code) on delete cascade,
  role         text not null,                    -- 보좌관 | 비서관 | 비서
  name         text not null,
  joined_on    date,
  left_on      date
);
create unique index if not exists member_staff_open_uniq
  on member_staff (member_code, role, name) where left_on is null;
create index if not exists member_staff_member_idx on member_staff (member_code);

-- 광역단체장 업무추진비 집행내역. expense.py 가 시도 누리집 게시물에서 뽑는다(전국 API 없음).
-- 한 줄이 카드 한 번. 게시물(source_url)마다 다시 받지 않고, 같은 기간이 고쳐 올라오면 그
-- 기간 줄을 바꾼다. 누구 돈인지는 org + used_at 으로 가른다 — 2026-07-01 전은 전임자다.
create table if not exists head_expense (
  source_url   text not null,
  seq          int  not null,
  org          text not null,                    -- '서울특별시' (단체장 화면의 headOrg 와 같다)
  period       text not null,                    -- '2026-08' | '2026-Q2'
  used_at      timestamp not null,
  place        text,
  purpose      text,
  amount       bigint not null,                  -- 원
  headcount    int,
  payment      text,
  kind         text,                             -- 비목(기관·시책). 없는 곳이 많다
  primary key (source_url, seq)
);
create index if not exists head_expense_org_idx on head_expense (org, used_at);
-- 화면의 달별 합계. 줄을 다 내려받아 더하면 PostgREST 1000행 제한에 조용히 잘린다.
create or replace view head_expense_month
with (security_invoker = true) as
select org, date_trunc('month', used_at)::date as month, count(*) as n, sum(amount) as total
from head_expense group by 1, 2;
grant select on head_expense_month to anon, authenticated;

-- 수집 로그
create table if not exists ingest_run (
  id         bigserial primary key,
  source     text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  rows       int,
  error      text
);

-- 의원별 요약. 수집 후 `ingest.py refresh` 로 갱신한다.
--
-- 집계는 반드시 여기(SQL)에서 한다. PostgREST 는 한 번에 최대 1000행만 반환하므로
-- 화면에서 행을 받아 세면 1000건이 넘는 의원의 수치가 조용히 잘린다.
create materialized view if not exists member_stats as
select
  m.code,
  m.is_incumbent,
  m.office,
  coalesce(s.rep_count, 0)   as rep_count,
  coalesce(s.co_count, 0)    as co_count,
  coalesce(s.rep_passed, 0)  as rep_passed,
  coalesce(s.rep_pending, 0) as rep_pending,
  coalesce(v.vote_total, 0)  as vote_total,
  coalesce(v.vote_yes, 0)    as vote_yes,
  coalesce(v.vote_no, 0)     as vote_no,
  coalesce(v.vote_blank, 0)  as vote_blank,
  coalesce(v.vote_absent, 0) as vote_absent,
  coalesce(p.pledge_count, 0)  as pledge_count,
  coalesce(p.pledge_done, 0)   as pledge_done,
  coalesce(p.pledge_judged, 0) as pledge_judged,
  coalesce(p.pledge_law, 0)    as pledge_law,
  coalesce(p.pledge_law_filed, 0)  as pledge_law_filed,
  coalesce(p.pledge_law_passed, 0) as pledge_law_passed
from member m
left join (
  select s.member_code,
    count(*) filter (where s.role = 'rep')                                as rep_count,
    count(*) filter (where s.role = 'co')                                 as co_count,
    count(*) filter (where s.role = 'rep' and b.proc_result like '%가결%') as rep_passed,
    count(*) filter (where s.role = 'rep' and b.proc_result is null)      as rep_pending
  from bill_sponsor s join bill b on b.bill_id = s.bill_id
  group by s.member_code
) s on s.member_code = m.code
left join (
  select member_code,
    count(*)                               as vote_total,
    count(*) filter (where result = '찬성') as vote_yes,
    count(*) filter (where result = '반대') as vote_no,
    count(*) filter (where result = '기권') as vote_blank,
    count(*) filter (where result = '불참') as vote_absent
  from vote group by member_code
) v on v.member_code = m.code
left join (
  -- 법안 관련 수치는 note 문자열이 아니라 근거(pledge_evidence)에서 직접 센다.
  -- note 로 세면 판정 규칙을 고칠 때마다 조용히 틀어진다. 실제로 그랬다 — 유형이
  -- 섞인 공약이 'partial:...' 로 바뀌면서 'law_passed' 만 보던 집계에서 빠졌다.
  select pl.member_code,
    count(*)                                        as pledge_count,
    count(*) filter (where st.status = '완료')       as pledge_done,
    count(*) filter (where st.pledge_id is not null) as pledge_judged,
    -- 입법 공약 셋은 판정과 같은 공약만 센다: 지금 임기(가장 최근 당선 선거) 국회의원 선거 공약, 22대부터.
    -- 지난 임기 공약 166건(72명)이 '발의' 로 세이고 있었다(판정 계획 P18).
    count(*) filter (where '입법' = any(pl.kinds) and pl.law_term)               as pledge_law,
    count(*) filter (where '입법' = any(pl.kinds) and pl.law_term and ev.n > 0)  as pledge_law_filed,
    count(*) filter (where '입법' = any(pl.kinds) and pl.law_term and ev.passed) as pledge_law_passed
  from (
    select x.*, coalesce(
             x.election_id = (select max(c.election_id) from candidacy c where c.member_code = x.member_code and c.elected)
             and x.election_id >= '20240410'
             and exists (select 1 from candidacy c where c.member_code = x.member_code
                         and c.election_id = x.election_id and c.office = '국회의원'), false) as law_term
    from pledge x
  ) pl
  left join pledge_status st on st.pledge_id = pl.id
  left join (
    -- judge.py JUDGED_CTE 의 ev 와 같은 조건이어야 한다 — 약속 뒤 발의, 철회 제외, 사람이 관련 없다고 한 근거
    -- 제외, 대안 가결도 통과, 공포되지 않은 가결은 통과 아님, 사람이 '일부만' 이라 한 근거는 통과로 세지 않음. 여기만 빠뜨리면 화면 숫자와 판정이 어긋난다.
    select e.pledge_id, count(*) as n,
           bool_or(split_part(coalesce(e.review, ''), ':', 1) <> 'partial'
                   and ((b.proc_result like '%가결%' and b.prom_dt is not null)
                        or (alt.proc_result like '%가결%' and alt.prom_dt is not null))) as passed
    from pledge_evidence e
    join pledge p0 on p0.id = e.pledge_id
    join bill b on b.bill_id = e.ref_id
                and b.proposed_at >= to_date(p0.election_id, 'YYYYMMDD')
    left join bill alt on alt.bill_id = b.alt_bill_id
    where e.kind = 'bill' and b.proc_result is distinct from '철회'
      and split_part(coalesce(e.review, ''), ':', 1) <> 'reject'
    group by e.pledge_id
  ) ev on ev.pledge_id = pl.id
  group by pl.member_code
) p on p.member_code = m.code;
create unique index if not exists member_stats_code_idx on member_stats (code);
create index if not exists member_stats_incumbent_idx on member_stats (is_incumbent) where is_incumbent;

-- 의원별 법안 목록을 정렬·제한해서 뽑기 위한 조인 뷰.
create or replace view member_bill
with (security_invoker = true) as
select s.member_code, s.role, b.bill_id, b.bill_no, b.name, b.committee,
       b.proposed_at, b.proc_result, b.proposer, b.detail_link
from bill_sponsor s join bill b on b.bill_id = s.bill_id;

-- 소속 정당 다수와 다르게 던진 표. `ingest.py refresh` 가 member_stats 와 함께 갱신한다.
--
-- member_stats 에 컬럼으로 넣지 않은 건 party_stats·region_stats 가 그 위에 서 있어서
-- 고치려면 셋을 같이 지웠다 다시 만들어야 하기 때문이다.
--
-- 규칙 (/rules 에 같은 문장이 있어야 한다):
-- - 의안마다 정당별로 찬성·반대·기권 중 가장 많은 쪽을 그 당의 다수로 본다. 불참은 표가 아니다.
-- - 그 당에서 표를 던진 사람이 3명 미만이거나 1위가 동률이면 다수가 없다고 보고 세지 않는다.
-- - 무소속은 '당' 이 아니라서 세지 않는다.
-- - 정당은 **지금** 정당이다. 표결 당시 정당 기록이 없다. 22대에서 당적이 바뀐 34명 중
--   27명은 위성정당 합당(국민의미래→국민의힘 등)이라 영향이 없지만, 나머지는 옮기기 전
--   표가 옮긴 당 기준으로 세진다. 화면에 이 한계를 적는다.
-- - 위성정당 이름으로 남은 사람(합당 전에 떠난 비례의원)은 party_line 으로 모당에 넣는다.
-- 정당 계보. 여러 당적이 '/' 로 이어져 오면 가장 최근 것을 쓰고, 위성정당은 모당으로 묶는다.
-- 22대 도중에 떠난 비례의원 일부는 합당 전 위성정당 이름(더불어민주연합·국민의미래)으로 남아
-- 있어서, 그대로 두면 표결 집계에서 따로 한 '당' 이 됐다(실측 5명). 화면의 web/src/lib/db.ts
-- partyLine 과 같은 표다.
create or replace function party_line(p text) returns text
language sql immutable as $$
  select case v
    when '더불어민주연합' then '더불어민주당'
    when '더불어시민당'   then '더불어민주당'
    when '국민의미래'     then '국민의힘'
    when '미래한국당'     then '국민의힘'
    else v end
  from (select nullif(trim(split_part(p, '/', array_length(string_to_array(p, '/'), 1))), '') as v) x
$$;

create materialized view if not exists member_party_line as
with v as (
  select v.bill_id, v.member_code, v.result,
         -- 역대 정당이 '/' 로 이어져 오면 가장 최근 것, 위성정당은 모당 (party_line)
         party_line(m.party) as party
  from vote v join member m on m.code = v.member_code
  where v.result in ('찬성', '반대', '기권')
), tally as (
  select bill_id, party, result,
         sum(count(*)) over (partition by bill_id, party)           as total,
         rank()        over (partition by bill_id, party order by count(*) desc) as rk,
         count(*)      over (partition by bill_id, party, count(*))  as tied
  from v where party is not null and party <> '무소속'
  group by bill_id, party, result
), line as (
  select bill_id, party, result from tally where rk = 1 and tied = 1 and total >= 3
)
select v.member_code as code,
       count(*)                                  as party_counted,
       count(*) filter (where v.result <> l.result) as against_party
from v join line l on l.bill_id = v.bill_id and l.party = v.party
group by v.member_code;
create unique index if not exists member_party_line_code_idx on member_party_line (code);

-- materialized view 는 RLS 대상이 아니라 직접 권한 부여
grant select on member_stats to anon, authenticated;
grant select on member_party_line to anon, authenticated;
grant select on member_bill to anon, authenticated;

-- 공동발의 관계. A 가 대표발의한 법안에 B 가 공동발의자로 이름을 올린 횟수(n)와
-- A 의 대표발의 수(nrep). 현직 국회의원끼리만. 수집 후 `ingest.py refresh` 로 갱신한다.
--
-- 의원마다 상위 5명(rk)만 둔다. 한 번이라도 같이 이름을 올린 쌍이 가능한 쌍의 86%
-- (2026-10 실측 38,168쌍)라 전부 그리면 모든 점이 서로 이어진다. 관계도와 의원 페이지 목록이
-- 같은 rk<=5 를 쓴다(관계도는 1,500행 남짓이라 PostgREST 1000행 상한에 걸려 둘로 나눠 읽는다).
-- 공동발의는 10명 서명이 필요해 당·팀 단위로 몰아 서명하는 일이 많다. 친분이 아니다.
create materialized view if not exists cosponsor_top as
with mp as (select code, name, party from member where is_incumbent and office = '국회의원'),
r as (
  select s.member_code as a, count(*) as nrep
  from bill_sponsor s join mp on mp.code = s.member_code
  where s.role = 'rep' group by 1
), e as (
  select r.member_code as a, c.member_code as b, count(*) as n,
         row_number() over (partition by r.member_code order by count(*) desc, c.member_code) as rk
  from bill_sponsor r
  join bill_sponsor c on c.bill_id = r.bill_id and c.role = 'co'
  join mp mb on mb.code = c.member_code
  where r.role = 'rep'
  group by r.member_code, c.member_code
)
select e.a, e.b, e.n, r.nrep, e.rk, mp.name as b_name, mp.party as b_party
from e join r using (a) join mp on mp.code = e.b
where e.rk <= 5;
create unique index if not exists cosponsor_top_ab_idx on cosponsor_top (a, b);
grant select on cosponsor_top to anon, authenticated;

-- 시도는 선관위 sd_name 이 정확하다. member.district 는 '서울 강서구병' 처럼
-- 시군구까지 붙어 있고 역대 값이 슬래시로 이어져 오기도 한다.
create or replace view member_region
with (security_invoker = true) as
select m.code, m.office, m.party, m.is_incumbent,
  case
    when c.sd_name = '전국' then '비례대표'
    when c.sd_name is not null then
      case regexp_replace(c.sd_name, '(특별자치시|특별자치도|특별시|광역시|자치도)$', '')
        when '경상남도' then '경남' when '경상북도' then '경북'
        when '전라남도' then '전남' when '전라북도' then '전북'
        when '충청남도' then '충남' when '충청북도' then '충북'
        when '경기도'   then '경기' when '강원도'   then '강원'
        when '제주도'   then '제주'
        else regexp_replace(c.sd_name, '(특별자치시|특별자치도|특별시|광역시|자치도|도)$', '')
      end
    when m.district = '비례대표' then '비례대표'
    else coalesce(nullif(split_part(split_part(m.district, '/', -1), ' ', 1), ''), '미상')
  end as region
from member m
left join lateral (
  select sd_name from candidacy c
  where c.member_code = m.code and c.elected and c.sd_name is not null
  order by c.election_id desc limit 1
) c on true;

-- 정당별 / 지역별 집계. 같은 컬럼 구성이라 화면에서 한 컴포넌트로 다룬다.
-- 법안·표결은 국회의원 묶음에만 센다. member_stats 는 사람의 경력 전체라, 22대 의원이었다가
-- 시도지사가 된 9명의 법안 619건·표결 1.3만 건이 시도지사 묶음에 섞였다(2026-10 실측).
create or replace view party_stats
with (security_invoker = true) as
select r.office,
  -- 역대 정당이 '/' 로 이어져 오면 가장 최근 것만 쓴다(party_line, 위성정당은 모당).
  -- 안 그러면 '더불어민주당', '더불어민주당/더불어민주당' 이 따로 집계된다.
  party_line(r.party) as name,
  count(*) as members,
  sum(s.rep_count) filter (where r.office = '국회의원') as rep_count,
  sum(s.co_count) filter (where r.office = '국회의원') as co_count,
  sum(s.rep_passed) filter (where r.office = '국회의원') as rep_passed,
  sum(s.vote_total) filter (where r.office = '국회의원') as vote_total,
  sum(s.vote_total - s.vote_absent) filter (where r.office = '국회의원') as vote_attended,
  sum(s.pledge_count) as pledge_count, sum(s.pledge_law) as pledge_law,
  sum(s.pledge_law_filed) as pledge_law_filed, sum(s.pledge_law_passed) as pledge_law_passed,
  sum(s.rep_pending) filter (where r.office = '국회의원') as rep_pending
from member_region r join member_stats s on s.code = r.code
where r.is_incumbent and r.party is not null
group by r.office, party_line(r.party);

create or replace view region_stats
with (security_invoker = true) as
select r.office, r.region as name, count(*) as members,
  sum(s.rep_count) filter (where r.office = '국회의원') as rep_count,
  sum(s.co_count) filter (where r.office = '국회의원') as co_count,
  sum(s.rep_passed) filter (where r.office = '국회의원') as rep_passed,
  sum(s.vote_total) filter (where r.office = '국회의원') as vote_total,
  sum(s.vote_total - s.vote_absent) filter (where r.office = '국회의원') as vote_attended,
  sum(s.pledge_count) as pledge_count, sum(s.pledge_law) as pledge_law,
  sum(s.pledge_law_filed) as pledge_law_filed, sum(s.pledge_law_passed) as pledge_law_passed,
  sum(s.rep_pending) filter (where r.office = '국회의원') as rep_pending
from member_region r join member_stats s on s.code = r.code
where r.is_incumbent
group by r.office, r.region;

-- 공개 기록(출결·정당 다수와 다른 표·재산·겸직·국외활동·연구단체·연구용역)을 현직 한 사람당 한 줄로.
-- 국회 활동 항목은 **지금 국회의원인 사람만** 센다. 22대 의원이었다가 시도지사가 된 사람의
-- 표결·출장이 시도지사 묶음에 섞였다(실측). 대수는 22대로 고정 — 현직 국회의원의 대수다.
-- 재산은 가장 최근 공개(퇴직 신고 제외). 단체장은 관보, 국회의원은 국회공보다.
create or replace view member_record
with (security_invoker = true) as
select r.code, r.office, r.region,
  party_line(r.party) as party,
  a.present, a.days,
  pl.party_counted, pl.against_party,
  ast.total_now_k as net_k,
  case when r.office = '국회의원' then
    (select count(*) from member_trip t where t.member_code = r.code and t.age = 22)::int end as trips,
  case when r.office = '국회의원' then
    (select count(*) from member_research x where x.member_code = r.code and x.age = 22)::int end as research,
  case when r.office = '국회의원' then
    (select count(*) from member_sidejob j where j.member_code = r.code and j.age = 22
       and j.decision_kind <> '허용')::int end as sidejob_flagged,
  case when r.office = '국회의원' then
    (select count(*) from member_study y where y.member_code = r.code and y.age = 22)::int end as studies
from member_region r
left join attendance a on a.member_code = r.code and a.age = 22 and r.office = '국회의원'
left join member_party_line pl on pl.code = r.code and r.office = '국회의원'
left join lateral (
  select total_now_k from asset_report x
  where x.member_code = r.code and x.kind <> '퇴직'
  order by x.notice_date desc limit 1
) ast on true
where r.is_incumbent;

-- 정당별·지역별 묶음. 비율은 합계끼리 나눈다(1인당 비율의 평균이 아니다) — 출석률 =
-- 출석 합 ÷ 회의일수 합. 재산은 평균이 몇 명에게 끌려가서 중간값이다.
create or replace view group_record_stats
with (security_invoker = true) as
select office, by, name,
  count(*)::int                                   as members,
  sum(present)::int                               as present,
  sum(days)::int                                  as days,
  sum(against_party)::int                         as against_party,
  sum(party_counted)::int                         as party_counted,
  count(net_k)::int                               as asset_n,
  round((percentile_cont(0.5) within group (order by net_k))::numeric)::bigint as net_median_k,
  sum(trips)::int                                 as trips,
  sum(research)::int                              as research,
  count(*) filter (where sidejob_flagged > 0)::int as sidejob_flagged,
  sum(studies)::int                               as studies
from (
  select 'party' as by, party as name, * from member_record where party is not null
  union all
  select 'region', region, * from member_record
) g
group by office, by, name;

-- 선수(몇 선)와 득표율. 국회의원은 열린국회정보가 term_count 를 주지만
-- 단체장·교육감은 없어서 선관위 당선 이력을 센다.
-- is_current 가 없으면 역대 당선인까지 2,400행이 넘어 PostgREST 1000행 상한에 걸린다.
create or replace view member_office_term
with (security_invoker = true) as
select
  c.member_code, c.office,
  count(*)                                        as wins,
  bool_or(m.is_incumbent and m.office = c.office) as is_current,
  max(c.election_id)                              as last_election,
  (array_agg(c.vote_rate order by c.election_id desc))[1] as last_vote_rate,
  (array_agg(c.district  order by c.election_id desc))[1] as last_district,
  min(c.election_id)                              as first_election
from candidacy c join member m on m.code = c.member_code
where c.elected and c.office is not null
group by c.member_code, c.office;

-- 지역으로 대표를 찾는 길(`/my`). member.district 는 직위마다 모양이 달라 못 쓴다
-- (국회의원 '대구 북구을', 시도지사 '대구광역시', 구시군의장 '검단구'). 특히 구시군의장의
-- '광주시' 는 경기 광주시인데 광주광역시와 구별이 안 된다. 선관위가 주는 sd_name/wiw_name
-- 만이 시도·시군구가 분리된 깨끗한 키다.
-- 현직으로 좁히는 이유: 역대까지 넣으면 2,285행이라 PostgREST 1000행 상한에 조용히 잘린다.
create or replace view member_area
with (security_invoker = true) as
select distinct on (c.member_code)
  c.member_code, coalesce(m.office, c.office) as office, c.sd_name, c.wiw_name
from candidacy c join member m on m.code = c.member_code and m.is_incumbent
-- 국회의원 출신 단체장이 의원 시절 지역구로 잡히지 않게 현재 직위의 당선만 본다.
where c.elected and c.office = coalesce(m.office, c.office)
order by c.member_code, c.election_id desc;

grant select on member_region, party_stats, region_stats, member_record, group_record_stats, member_office_term, member_area
  to anon, authenticated;


-- 내부 테이블: RLS 를 켜서 anon 접근을 막는다(pledge_doc 은 pledge_doc_link 다섯 칸만 열었다).
-- 수집기는 postgres 역할로 직접 접속하므로 RLS 를 우회한다.
alter table pledge_doc enable row level security;
alter table ingest_run enable row level security;

-- 같은 선거구에 함께 나온 두 후보의 공약이 같은 것을 약속하는 쌍.
--
-- 한 지역에 나온 후보들의 공약은 비슷비슷하다. 유권자가 '누가 무엇을 다르게 약속했나'
-- 를 보려면 무엇이 같은지 먼저 갈라 줘야 한다.
--
-- 공약서(대표공약)끼리만 본다. 당선인은 선거공보 전체 공약도 있지만 낙선자는 공약서
-- 5~10개뿐이라 섞으면 비교가 기울어진다. 국회의원은 아예 대상이 아니다 — 선관위가
-- 선거 후 당선인 공약만 남겨 낙선자 것을 구할 수 없다.
--
-- a < b 로 한 번만 둔다. 방향이 없는 관계라 두 줄로 두면 화면에서 두 번 센다.
create table if not exists pledge_overlap (
  a        bigint references pledge(id) on delete cascade,
  b        bigint references pledge(id) on delete cascade,
  score    numeric,               -- LLM confidence 0~1
  summary  text,                  -- 무엇이 같은지 한 줄
  -- 겹친 내용이 확인할 수 있을 만큼 구체적인가. false 면 화면에 내보내지 않는다.
  -- 구청장 후보는 대표공약 5개에 경제·복지·교통을 통째로 담는 일이 많아, 표어끼리
  -- 붙으면 '살기 좋은 수영구' 와 '건강도시 수영' 이 이어진다. 읽는 사람이 새로 아는
  -- 게 없다. confidence 로는 안 갈린다 — 0.85 이상에도 표어끼리가 섞여 있었다.
  specific boolean,
  primary key (a, b)
);
create index if not exists pledge_overlap_b_idx on pledge_overlap (b);

-- 같은 사업이 차수를 바꿔 여러 번 공고된다. 발주기관·공고명·예산이 같으면 한 건으로
-- 본다 (member_district_bid 가 쓰는 규칙과 같다).
--
-- 단체장·교육감 화면이 쓴다. 이들은 국회의원과 달리 **본인이 그 발주기관의 장**이라
-- 지역구를 기관명으로 옮기는 과정이 필요 없다 — 기관명으로 바로 찾으면 된다.
create or replace view bid_notice_uniq
with (security_invoker = true) as
select id, name, org, budget, notice_at, region, url
from bid_notice_first;

-- 공개 읽기 전용
alter table member enable row level security;
alter table bill enable row level security;
alter table bill_sponsor enable row level security;
alter table vote enable row level security;
alter table plenary_bill enable row level security;
alter table candidacy enable row level security;
alter table pledge enable row level security;
alter table pledge_status enable row level security;
alter table pledge_evidence enable row level security;
alter table election enable row level security;
alter table sg_type enable row level security;
alter table ordinance enable row level security;
alter table bid_notice enable row level security;
alter table member_sigungu enable row level security;
alter table pledge_overlap enable row level security;
alter table asset_report enable row level security;
alter table attendance enable row level security;
alter table member_sidejob enable row level security;
alter table member_trip enable row level security;
alter table member_research enable row level security;
alter table member_study enable row level security;
alter table member_staff enable row level security;
alter table head_expense enable row level security;

do $$
declare t text;
begin
  foreach t in array array['member','bill','bill_sponsor','vote','plenary_bill','candidacy','pledge','pledge_status','pledge_evidence','election','sg_type','ordinance','bid_notice','member_sigungu','pledge_overlap','asset_report','attendance','member_sidejob','member_trip','member_research','member_study','member_staff','head_expense']
  loop
    execute format('drop policy if exists public_read on %I', t);
    execute format('create policy public_read on %I for select using (true)', t);
  end loop;
end $$;

-- 지방재정365 세부사업별 세출현황(budget_biz)은 뺐다.
--
-- 한 회계연도가 47만 행 / 163MB 라 Supabase 무료 500MB 를 거의 다 먹는다 (실측:
-- 271MB → 434MB). 대는 값이 그만큼 안 나왔다 — 사업명 유사도로는 '노인 보청기' 와
-- '노인 성인용 보행기' 가 구별되지 않아 완도군 표본에서 후보 14건 중 6건만 맞았다.
--
-- 되살리려면: 커밋 f42729c 의 collector/budget.py 와 DDL 을 꺼내 쓴다.
-- 용량이 모자라면 budget.py --min 100000000 (1억 이상만; 사업 수 43%, 금액 97%).
--
-- 열린재정 세부사업(fiscal_program)도 같은 이유로 뺐다. 전국 단위 덩어리 사업이라
-- 지명이 든 것이 13%, LLM 매칭 정밀도 10건 중 5건, 맞게 붙어도 의원에게 귀속되지
-- 않는다. 열린재정이 세세사업(내역사업)을 열면 커밋 85cba97 의 collector/fiscal.py
-- 에서 다시 시작한다 (잰 값이 모듈 docstring 에 있다).

-- 비어 있는 국회의원 지역구. 선관위 당선 기록과 국회 현역 명부를 대조해 센다.
--
-- 왜 필요한가: 22대 정원은 300명인데 현역 API 는 299명을 준다. 화면에 299 만
-- 나오면 읽는 사람이 '1명이 어디 갔지' 에서 막힌다 (실측: 권성동 의원이 2026-06-18
-- 표결을 끝으로 명부에서 빠졌고, 강릉시는 2026-06-03 재보궐 대상이 아니었다).
--
-- 정원 300 을 코드에 박지 않는다. 선거법이 바뀌면 틀어진다. 대신 최근 총선의
-- 지역구 수를 세어 모집단으로 쓴다.
--
-- 국회의원만 본다. 단체장·교육감은 현역 명부를 주는 API 가 없어서, 임기 중
-- 사퇴·구속으로 자리가 비어도 우리 쪽에서는 알 방법이 없다.
-- 비례대표도 뺀다. 승계 순번으로 채워져 '빈 지역구' 라는 개념이 없다.
create or replace view vacant_seat
with (security_invoker = true) as
with gen as (
  -- 가장 최근 '총선'. 재보궐에는 비례대표 선거(7)가 없다는 점으로 가른다.
  -- 최신 선거를 그냥 쓰면 재보궐(14곳)이 잡혀 모집단이 통째로 틀어진다.
  select max(election_id) as id from candidacy where sg_typecode = '7' and elected
), seat as (
  select c.sd_name, c.district from candidacy c cross join gen
  where c.sg_typecode = '2' and c.elected and c.election_id = gen.id
), holder as (
  -- 선거구마다 가장 최근 당선자. 그 뒤의 재보궐 당선자가 있으면 그 사람이다.
  select distinct on (s.sd_name, s.district)
         s.sd_name, s.district, c.name, c.party, c.election_id, c.member_code
  from seat s
  cross join gen
  join candidacy c on c.sg_typecode = '2' and c.elected
       and c.sd_name = s.sd_name and c.district = s.district
       and c.election_id >= gen.id
  order by s.sd_name, s.district, c.election_id desc
)
select h.sd_name, h.district, h.name as last_name, h.party as last_party,
       h.election_id as last_election
from holder h
left join member m on m.code = h.member_code
where not coalesce(m.is_incumbent, false) or m.office is distinct from '국회의원';

grant select on vacant_seat to anon, authenticated;

-- ==== 주간 기록 메일: 구독 ====
-- /my 에서 지역을 고르고 메일 주소를 넣은 사람. 메일 주소·지역·신청/확인 시각만 둔다.
-- 해지하면 행을 지운다(남겨 둘 이유가 없다). 확인하지 않은 주소는 digest.py 가 7일 뒤 지운다.
-- token 은 확인·해지 링크의 열쇠다. 로그인이 없으니 이것을 가진 사람이 곧 주인이다.
--
-- 다른 표와 달리 공개 읽기 정책이 없다. RLS 만 켜고 anon·authenticated 권한까지 거둔다 — anon 키는
-- 공개값이라 정책 하나만 잘못 붙어도 메일 주소가 통째로 나간다. 쓰기는 web/src/app/api/subscription/route.ts
-- 가 service_role 키로 아래 세 함수만 부른다. 발송(collector/digest.py)은 postgres 로 직접 붙는다.
create table if not exists subscriber (
  id              bigserial primary key,
  email           text not null unique check (email = lower(email) and length(email) <= 254),
  sd_name         text not null,                 -- /my 의 시도 (광주·전남은 '전남광주통합특별시')
  wiw_name        text not null default '',      -- '' 이면 시도 전체
  token           uuid not null unique default gen_random_uuid(),
  created_at      timestamptz not null default now(),   -- 신청
  confirm_sent_at timestamptz,                           -- 확인 메일을 마지막으로 보낸 때
  confirmed_at    timestamptz                            -- 동의(메일 링크의 '구독 확인')
);
alter table subscriber enable row level security;

-- 주마다 누구를 처리했나. (구독자, 주) 기본키라 같은 주에 두 번 보내지 않는다 — digest.py 는
-- 보내기 전에 여기 먼저 적고, 못 보냈으면 지운다. sent = false 는 그 주 기록이 없어 안 보낸 것.
create table if not exists digest_log (
  subscriber_id bigint  not null references subscriber(id) on delete cascade,
  week          date    not null,                -- 그 주 월요일(KST). 담는 기간은 앞 7일
  sent          boolean not null,
  at            timestamptz not null default now(),
  primary key (subscriber_id, week)
);
alter table digest_log enable row level security;
revoke all on subscriber, digest_log from anon, authenticated;

-- 신청. 확인 메일을 보내야 하면 token, 아니면 null.
-- - 이미 확인된 주소는 아무것도 바꾸지 않는다. 남이 내 구독의 지역을 바꾸지 못하게. 지역을 바꾸려면 해지 후 다시.
-- - 확인 메일은 주소마다 10분에 한 통, 전체 한 시간에 30통까지 — 남의 주소로 메일 폭탄을 쏘는 데 쓰이지
--   않게. IP 를 저장하지 않는 대신 이것으로 막는다. 넘으면 'subscription_busy'.
create or replace function subscription_request(p_email text, p_sd text, p_wiw text) returns uuid
language plpgsql as $$
declare t uuid; last_sent timestamptz;
begin
  if (select count(*) from subscriber where confirm_sent_at > now() - interval '1 hour') >= 30 then
    raise exception 'subscription_busy';
  end if;
  insert into subscriber (email, sd_name, wiw_name) values (lower(trim(p_email)), p_sd, p_wiw)
  on conflict (email) do update set sd_name = excluded.sd_name, wiw_name = excluded.wiw_name
    where subscriber.confirmed_at is null
  returning token, confirm_sent_at into t, last_sent;
  if t is null or last_sent > now() - interval '10 minutes' then
    return null;
  end if;
  update subscriber set confirm_sent_at = now() where token = t;
  return t;
end $$;

-- 확인. 마지막 확인 메일이 7일 안이어야 한다. 이미 확인된 것은 그대로 true(다시 쓰지 않는다).
create or replace function subscription_confirm(p_token uuid) returns boolean
language sql as $$
  update subscriber set confirmed_at = now()
  where token = p_token and confirmed_at is null and confirm_sent_at > now() - interval '7 days';
  select exists (select 1 from subscriber where token = p_token and confirmed_at is not null);
$$;

-- 해지. 행을 지운다(digest_log 도 함께). 없는 토큰이면 false.
create or replace function subscription_stop(p_token uuid) returns boolean
language sql as $$
  with gone as (delete from subscriber where token = p_token returning 1)
  select exists (select 1 from gone);
$$;

revoke execute on function subscription_request(text, text, text), subscription_confirm(uuid), subscription_stop(uuid)
  from public, anon, authenticated;
grant execute on function subscription_request(text, text, text), subscription_confirm(uuid), subscription_stop(uuid)
  to service_role;

-- ==== 주간 이슈 본문 ====
-- 표 정의는 supabase/weekly_issue.sql 에 따로 있다. .github/workflows/issues.yml 이 push 때마다 그 파일을 다시 적용한다.

-- ==== 주간 이슈 뉴스레터: 구독 ====
-- 홈·/issue 의 신청 폼으로 받은 사람. 지역 메일(subscriber)과는 따로 둔다 — 받는 것도, 동의한 목적도 다르다.
-- 메일 주소와 신청·동의·확인 시각만 둔다. 해지하면 행을 지우고, 확인하지 않은 신청은 7일 뒤 지운다
-- (letter_request 가 부를 때마다, 발송 스크립트도 보내기 전에).
-- subscriber 와 같이 공개 읽기 정책이 없고 anon·authenticated 권한을 거둔다. 쓰기는
-- web/src/app/api/letter/route.ts 가 service_role 키로 아래 세 함수만 부른다.
create table if not exists letter_subscriber (
  id              bigserial primary key,
  email           text not null unique check (email = lower(email) and length(email) <= 254),
  token           uuid not null unique default gen_random_uuid(),
  created_at      timestamptz not null default now(),   -- 처음 신청
  agreed_at       timestamptz not null default now(),   -- 수집·이용 동의(폼의 체크). 확인 전 다시 신청하면 그때로
  confirm_sent_at timestamptz,                           -- 확인 메일을 마지막으로 보낸 때
  confirmed_at    timestamptz                            -- 메일 링크의 '구독 확인'
);
alter table letter_subscriber enable row level security;
revoke all on letter_subscriber from anon, authenticated;

-- 신청. 확인 메일을 보내야 하면 token, 아니면 null(이미 확인된 주소, 10분 안에 보낸 주소).
-- 확인 메일 제한은 subscription_request 와 같다: 주소마다 10분에 한 통, 전체 한 시간에 30통. 넘으면 'letter_busy'.
create or replace function letter_request(p_email text) returns uuid
language plpgsql as $$
declare t uuid; last_sent timestamptz;
begin
  delete from letter_subscriber
  where confirmed_at is null and coalesce(confirm_sent_at, created_at) < now() - interval '7 days';
  if (select count(*) from letter_subscriber where confirm_sent_at > now() - interval '1 hour') >= 30 then
    raise exception 'letter_busy';
  end if;
  insert into letter_subscriber (email) values (lower(trim(p_email)))
  on conflict (email) do update set agreed_at = now()
    where letter_subscriber.confirmed_at is null
  returning token, confirm_sent_at into t, last_sent;
  if t is null or last_sent > now() - interval '10 minutes' then
    return null;
  end if;
  update letter_subscriber set confirm_sent_at = now() where token = t;
  return t;
end $$;

-- 확인. 마지막 확인 메일이 7일 안이어야 한다. 이미 확인된 것은 그대로 true.
create or replace function letter_confirm(p_token uuid) returns boolean
language sql as $$
  update letter_subscriber set confirmed_at = now()
  where token = p_token and confirmed_at is null and confirm_sent_at > now() - interval '7 days';
  select exists (select 1 from letter_subscriber where token = p_token and confirmed_at is not null);
$$;

-- 해지. 행을 지운다. 없는 토큰이면 false.
create or replace function letter_stop(p_token uuid) returns boolean
language sql as $$
  with gone as (delete from letter_subscriber where token = p_token returning 1)
  select exists (select 1 from gone);
$$;

revoke execute on function letter_request(text), letter_confirm(uuid), letter_stop(uuid)
  from public, anon, authenticated;
grant execute on function letter_request(text), letter_confirm(uuid), letter_stop(uuid)
  to service_role;

-- ==== 주간 이슈 뉴스레터: 발송 기록 ====
-- 한 구독자에게 한 호 한 통: (구독자, 호) 기본키. collector/letter.py 가 보내기 **전에** 적고(겹친 실행이 있어도
-- 한쪽만 적힌다) 못 보내면 지운다 — digest_log 와 같은 방식. sent_at 은 Gmail 하루 한도(약 500통)를 세는 데도 쓴다.
-- 해지(letter_stop)로 구독자 행이 지워지면 기록도 같이 지워지고, 호를 지우면 그 호의 기록도 지워진다.
-- weekly_issue.sql 이 먼저 적용돼 있어야 한다(참조). 몇 번을 다시 돌려도 같은 결과다.
create table if not exists letter_log (
  subscriber_id bigint not null references letter_subscriber (id) on delete cascade,
  slug          text not null references weekly_issue (slug) on delete cascade,
  sent_at       timestamptz not null default now(),
  primary key (subscriber_id, slug)
);
create index if not exists letter_log_sent_at_idx on letter_log (sent_at);
alter table letter_log enable row level security;
revoke all on letter_log from anon, authenticated;

-- ==== 공약 판정 이력·근거 원문 ====
-- 판정은 지금처럼 규칙표(judge.py DECIDE_SQL)가 하고, 판정이 바뀔 때마다 "어떤 근거 기록의 어떤 버전
-- 때문인지" 를 남긴다. 설계: docs/superpowers/specs/2026-10-12-pledge-evidence-tracking.md
--
-- 운영 적용 순서(백필): 이 덩어리(A–E) → `python judge.py snapshot` → 다음 덩어리 '기준선과 트리거'.
-- 기준선의 versions 가 비면 첫 변경이 전부 '근거 연결' 로 잘못 찍힌다.

-- A. 수집 시각. 주간 기록 메일의 bill.created_at 과 같은 칸이다(새 기록·증분 대조가 같이 쓴다).
--    기존 행은 '-infinity' 상수 — 표를 다시 쓰지 않고(Disk IO), 칸을 단 주에 전부 '새 기록' 이 되지 않는다.
--    상수 기본값으로 더한 뒤 기본값만 now() 로 바꾼다. 수집기는 이 칸을 쓰지 않아 insert 때의 now() 가 남는다.
alter table bill       add column if not exists created_at timestamptz not null default '-infinity';
alter table bill       alter column created_at set default now();
alter table ordinance  add column if not exists created_at timestamptz not null default '-infinity';
alter table ordinance  alter column created_at set default now();
alter table bid_notice add column if not exists created_at timestamptz not null default '-infinity';
alter table bid_notice alter column created_at set default now();
create index if not exists ordinance_ordin_id_idx on ordinance (ordin_id);  -- 같은 조례의 다음 제·개정(폐지 포함)

-- B. 대안반영폐기 법안 → 그 대안. 잇는 규칙은 ingest.LINK_ALT_SQL 이 bill.alt_bill_id 에 적고,
--    judge.py DECIDE_SQL 도 같은 칸으로 잇는다. 스냅숏(source_version.facts)과 /pledge/[id] 가 쓴다.
create or replace view bill_alt with (security_invoker = true) as
select b.bill_id, alt.bill_id as alt_id, alt.name as alt_name, alt.proc_result as alt_result, alt.proc_dt as alt_dt
from bill b
join bill alt on alt.bill_id = b.alt_bill_id;
grant select on bill_alt to anon, authenticated;

-- C. 근거 기록의 버전. 본문은 원천 표(bill·ordinance·bid_notice)에 있고 여기엔 판정에 쓰이는 칸과 해시만.
--    직전 버전과 해시가 다를 때만 한 줄(judge.py snapshot) — A→B→A 도 세 줄로 남는다.
create table if not exists source_version (
  id           bigserial primary key,
  kind         text not null check (kind in ('bill','ordin','bid')),
  ref_id       text not null,                 -- pledge_evidence.ref_id 와 같은 값
  content_hash text not null,                 -- judge.content_hash(정규화 본문, facts)
  facts        jsonb not null,                -- bill {name,proc_result,proc_dt,alt_id,alt_result}
                                              -- ordin {last_id,name,rr_kind,effective_at,announced_at} · bid {name,budget,notice_at}
  seen_at      timestamptz not null default now()
);
create index if not exists source_version_ref_idx on source_version (kind, ref_id, id desc);

-- D. 근거 = 기존 pledge_evidence 에 칸을 더한다. 기존 행은 전부 null 로 시작(표를 다시 쓰지 않음).
alter table pledge_evidence
  add column if not exists version_id  bigint references source_version(id) on delete set null,
  add column if not exists quote       text,     -- norm(본문)[quote_start:quote_end] 그대로. '' = 모델이 "해당 부분 없음"
  add column if not exists quote_start int,      -- 유니코드 코드포인트 오프셋(파이썬 str 인덱스)
  add column if not exists quote_end   int,
  add column if not exists quote_ok    boolean,  -- null 미확인 · true 원문에 있음 · false 없음/빈 구절
  add column if not exists model       text,     -- 'gemini:gemini-3.5-flash' | 'reviewer:#123' | null(이 칸 전 연결)
  add column if not exists prompt      text,     -- 'match:9c41e2ab' (judge.PROMPT_VERSION)
  add column if not exists linked_at   timestamptz;  -- 기존 행 null
alter table pledge_evidence alter column linked_at set default now();
alter table pledge_evidence drop constraint if exists pledge_evidence_quote_span;
alter table pledge_evidence add constraint pledge_evidence_quote_span
  check (quote_start is null or (quote_start >= 0 and quote_end > quote_start));
create index if not exists pledge_evidence_ref_idx on pledge_evidence (kind, ref_id);  -- 바뀐 기록 → 영향 공약
-- 사람 검수 표시(판정 계획 T0.5, 결정 M). 사람은 판정을 고치지 않고 근거에 표시만 단다 — 판정은 규칙표가 이것을 읽어 낸다(T1.1).
-- null 미검수 · 'ok:YYYY-MM-DD' 맞음 · 'reject:YYYY-MM-DD' 관련 없음(판정에 안 씀) · 'partial:YYYY-MM-DD' 일부·미공포(진행까지).
-- model 칸은 '누가 연결했나' 로 그대로 둔다. 표시한 근거는 재대조(judge.save_evidence)·공보 재파싱(parse_pledges)이 덮지 않는다.
alter table pledge_evidence add column if not exists review text;
alter table pledge_evidence drop constraint if exists pledge_evidence_review_form;
alter table pledge_evidence add constraint pledge_evidence_review_form
  check (review is null or review ~ '^(ok|reject|partial):[0-9]{4}-[0-9]{2}-[0-9]{2}');
-- 임기 첫해 발주 근거의 '취임 전 같은 사업 공고'(결정 J, 표시만 — 판정에 쓰지 않는다). judge.py prior 가 채운다.
-- 'design:<bid_design.id>' | 'bid:<bid_notice.id>'. 웹이 공고명을 읽도록 bid_design 에 읽기 정책을 단다(공개 공고).
alter table pledge_evidence add column if not exists prior_ref text;
drop policy if exists public_read on bid_design;
create policy public_read on bid_design for select using (true);
-- 끝에 ':llm' 이 붙으면 LLM 이 정답 표본에서 표시한 것이다(판정 계획 T1.8). 형식 check 는 끝을 막지 않아 그대로 통과하고,
-- 판정은 첫 칸(ok·reject·partial)만 읽는다. 화면이 '사람 확인'·'LLM 확인' 을 가른다.

-- E. 판정 변경 이력. 현재 상태는 pledge_status 그대로.
--    공약 원문이 바뀌어 공약이 새로 만들어지면(nec.py·parse_pledges.py 의 delete → insert) 이력도 새로 시작한다.
create table if not exists pledge_status_log (
  id          bigserial primary key,
  pledge_id   bigint not null references pledge(id) on delete cascade,
  at          timestamptz not null default now(),
  status      text not null,
  note        text,
  decided_by  text not null,
  prev_status text,                              -- null = 기준선(첫 줄)
  prev_note   text,
  versions    bigint[] not null default '{}',    -- 그때 연결돼 있던 근거들의 최신 source_version.id
  rule        text,                              -- judge.RULE_VERSION, 사람이 SQL 로 고치면 'manual', 기준선 null
  reason      text not null check (reason in ('baseline','reviewer','llm','evidence','source','rule','elapsed','input'))
);
-- 사유 'llm'(T1.8) 을 더할 때 운영에서는 아래 두 문을 돌린다(표가 이미 있어 위 create 의 check 는 바뀌지 않는다).
alter table pledge_status_log drop constraint if exists pledge_status_log_reason_check;
alter table pledge_status_log add constraint pledge_status_log_reason_check
  check (reason in ('baseline','reviewer','llm','evidence','source','rule','elapsed','input'));
create index if not exists pledge_status_log_pledge_idx on pledge_status_log (pledge_id, id);
create index if not exists pledge_status_log_at_idx on pledge_status_log (at);   -- 주간 메일·지표

create or replace function pledge_versions(p_pledge bigint) returns bigint[]
language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(v.id order by v.id), '{}')
  from pledge_evidence e
  cross join lateral (select s.id from source_version s
                      where s.kind = e.kind and s.ref_id = e.ref_id order by s.id desc limit 1) v
  where e.pledge_id = p_pledge
$$;

-- 판정을 쓰는 모든 길(judge.py decide, 검수자의 SQL Editor)이 여기를 지난다. DECIDE_SQL 의 is distinct from
-- 덕에 바뀐 행에서만 돈다. 신뢰도(confidence)만 바뀐 것은 사건이 아니라 건너뛴다.
-- 사유는 실행 맥락(judge.reason)이 먼저다. 규칙 판 적용(decide --rule)과 검수 실행은 앞서 지난 판으로 한 주의
-- 입력 변화를 털어 낸 뒤라 그 실행의 변화는 전부 그 사유다. 근거 비교는 '직전 이력 줄' 과 견주는데, 판정은 그대로이고
-- 근거만 바뀐 공약은 그 사이 줄이 없어 비교 대상이 낡는다. 출처 추적은 털어 내기(snapshot 뒤)가 맡는다(판정 계획 T0.1).
-- rule 칸에는 그때의 판 이름을 남긴다. 판 이름만 다르다고 'rule' 로 보지 않는다 — 기준선의 rule 이 null 이라
-- 첫 규칙 변경이 'input' 으로 찍히고, 직전 줄이 오래되면 사유가 틀렸다(판정 계획 P10).
create or replace function log_pledge_status() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  prev pledge_status_log;
  v    bigint[] := pledge_versions(new.pledge_id);
  r    text := coalesce(nullif(current_setting('judge.rule', true), ''), 'manual');
  now_refs text[]; prev_refs text[];
begin
  if tg_op = 'UPDATE' and (old.status, old.note, old.decided_by)
     is not distinct from (new.status, new.note, new.decided_by) then
    return null;
  end if;
  select * into prev from pledge_status_log where pledge_id = new.pledge_id order by id desc limit 1;
  select array_agg(kind || ':' || ref_id order by kind, ref_id) into now_refs  from source_version where id = any(v);
  select array_agg(kind || ':' || ref_id order by kind, ref_id) into prev_refs from source_version where id = any(prev.versions);
  insert into pledge_status_log (pledge_id, status, note, decided_by, prev_status, prev_note, versions, rule, reason)
  values (new.pledge_id, new.status, new.note, new.decided_by, prev.status, prev.note, v, r,
    case
      when prev.id is null                      then 'baseline'
      when new.decided_by = 'reviewer' or current_setting('judge.reason', true) = 'reviewer' then 'reviewer'
      when current_setting('judge.reason', true) = 'llm'  then 'llm'   -- 정답 표본 LLM 검수 반영(sample_review apply)
      when current_setting('judge.reason', true) = 'rule' then 'rule'
      when now_refs is distinct from prev_refs  then 'evidence'   -- 근거가 붙거나 떨어짐
      when v is distinct from prev.versions     then 'source'     -- 같은 근거, 원천 기록이 바뀜
      when prev.note = 'none_early' and new.note in ('none_2y', 'none_partial') then 'elapsed'
      else 'input'                                                 -- 유형 분류·대조 실행 여부가 바뀜
    end);
  return null;
end $$;

alter table source_version    enable row level security;
alter table pledge_status_log enable row level security;
-- 파일 앞쪽 public_read 배열은 이 덩어리보다 먼저 돌아 새 표가 아직 없다. 다시 돌려도 되게 drop 을 앞에 단다.
drop policy if exists public_read on source_version;
create policy public_read on source_version    for select using (true);
drop policy if exists public_read on pledge_status_log;
create policy public_read on pledge_status_log for select using (true);
revoke execute on function pledge_versions(bigint) from public, anon, authenticated;
-- Supabase 기본 권한이 새 표·뷰에 anon 쓰기까지 준다(pledge_doc_link 사건, ops.md). 정책이 막아도 권한부터 거둔다.
revoke insert, update, delete on bill_alt, source_version, pledge_status_log from anon, authenticated;

-- ==== 공약 판정 이력: 기준선과 트리거 ====
-- 위 덩어리와 따로 둔다. 운영에서는 `judge.py snapshot` 이 첫 버전을 다 만든 **뒤에** 이 덩어리를 한 트랜잭션으로
-- 돌린다 — 먼저 돌리면 기준선의 versions 가 비어 첫 변경이 전부 '근거 연결' 로 찍힌다.
-- 지난 판정 이력은 되살릴 수 없다 — 기준선 at 은 pledge_status.updated_at(마지막으로 판정이 바뀐 때)이고
-- 화면에는 '기록 시작 시점 판정' 으로 적는다.
insert into pledge_status_log (pledge_id, at, status, note, decided_by, versions, rule, reason)
select s.pledge_id, s.updated_at, s.status, s.note, s.decided_by, pledge_versions(s.pledge_id), null, 'baseline'
from pledge_status s
where not exists (select 1 from pledge_status_log l where l.pledge_id = s.pledge_id);
drop trigger if exists pledge_status_log_trg on pledge_status;
create trigger pledge_status_log_trg after insert or update on pledge_status
  for each row execute function log_pledge_status();

-- ==== 주간 기록 메일: 새 기록 ====
-- '이번 주에 새로 들어온 기록' 을 가르는 시각. 수집기는 이 칸을 쓰지 않아 insert 때의 now() 가 남는다
-- (ingest.upsert·replace 는 넘긴 칸만 쓴다). 사건 날짜(proposed_at·voted_at)로 가르지 않는 이유:
-- 국회 API 가 며칠 늦게 주는 기록이 이미 보낸 주에 떨어져 영영 빠진다. 수집 시각이면 주와 주가 이어 붙는다.
-- 이미 있던 행은 '-infinity' 로 둔다. now() 로 더하면 칸을 더한 주에 법안 1.9만 건이 전부 '새 기록' 이 된다.
-- 상수 기본값으로 더한 뒤 기본값만 now() 로 바꾼다 — 상수라 표를 다시 쓰지 않는다(Disk IO, ops.md).
-- bill.created_at 은 위 '공약 판정 이력·근거 원문' 덩어리(A)가 만든다(증분 대조도 같이 쓴다).
alter table vote add column if not exists created_at timestamptz not null default '-infinity';
alter table vote alter column created_at set default now();
-- attendance 는 ingest.py attendance 가 내용이 바뀐 날 그 대수를 통째로 다시 넣는다(replace). 그래서 이 칸은
-- '이 누적값이 들어온 때' 다 — 새 회기 파일이 오면 그 대수 전원이 그 주에 한 줄씩 잡힌다.
alter table attendance add column if not exists created_at timestamptz not null default '-infinity';
alter table attendance alter column created_at set default now();
-- 공약은 칸을 더하지 않는다. pledge_status.updated_at 은 신뢰도만 바뀌어도 움직이므로(judge.py DECIDE_SQL)
-- 판정 이력 pledge_status_log 에서 상태가 실제로 바뀐 줄만 쓴다.

-- 이번 주(p_week = 월요일, KST) 메일을 아직 처리하지 않은 확인된 구독자. 그 주가 시작되기 전에 확인한
-- 사람만 — 수요일에 확인하면 다음 월요일부터 받는다.
create or replace function digest_due(p_week date)
returns table (id bigint, email text, sd_name text, wiw_name text, token uuid)
language sql stable as $$
  select s.id, s.email, s.sd_name, s.wiw_name, s.token
  from subscriber s
  where s.confirmed_at < (p_week::timestamp at time zone 'Asia/Seoul')
    and not exists (select 1 from digest_log d where d.subscriber_id = s.id and d.week = p_week)
  order by s.id
$$;

-- 사람들(p_codes)의 [p_from, p_to) 새 기록. 화면과 같은 정의다 — 대표발의만(공동발의는 합산하지 않는다),
-- 표결은 결과별 건수, 출결은 누적값, 공약은 판정 변화(이전 → 지금)와 자동/검수.
create or replace function digest_changes(p_codes text[], p_from timestamptz, p_to timestamptz)
returns table (member_code text, kind text, data jsonb)
language sql stable as $$
  select s.member_code, 'bill'::text,
         jsonb_build_object('bill_id', b.bill_id, 'name', b.name, 'proposed_at', b.proposed_at)
  from bill_sponsor s join bill b on b.bill_id = s.bill_id
  where s.member_code = any(p_codes) and s.role = 'rep'
    and b.created_at >= p_from and b.created_at < p_to
  union all
  select v.member_code, 'vote'::text, jsonb_build_object('result', v.result, 'n', count(*))
  from vote v
  where v.member_code = any(p_codes) and v.created_at >= p_from and v.created_at < p_to
  group by v.member_code, v.result
  union all
  select a.member_code, 'attendance'::text,
         jsonb_build_object('age', a.age, 'session_no', a.session_no, 'as_of', a.as_of,
                            'present', a.present, 'days', a.days)
  from attendance a
  where a.member_code = any(p_codes) and a.created_at >= p_from and a.created_at < p_to
  union all
  -- 기준선(prev_status null)·사유만 바뀐 줄·규칙 판 변경(reason 'rule')은 싣지 않는다. 한 주에 두 번 바뀌면 두 줄.
  select p.member_code, 'pledge'::text,
         jsonb_build_object('pledge_id', p.id, 'title', p.title, 'order_no', p.order_no,
                            'status', l.status, 'prev', l.prev_status, 'decided_by', l.decided_by)
  from pledge_status_log l join pledge p on p.id = l.pledge_id
  where p.member_code = any(p_codes) and l.at >= p_from and l.at < p_to
    and l.prev_status is not null and l.prev_status <> l.status and l.reason <> 'rule'
$$;

revoke execute on function digest_due(date), digest_changes(text[], timestamptz, timestamptz)
  from public, anon, authenticated;
