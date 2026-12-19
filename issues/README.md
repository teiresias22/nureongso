# 주간 이슈

사이트(홈 맨 위 한 줄, `/issue`, 각 호, 사이트맵)는 DB 의 `weekly_issue` 표에서 읽는다(`web/src/lib/issue.ts`, 표 정의는
`supabase/weekly_issue.sql`). **표에 한 줄이 들어가면 그게 곧 발행이다 — 사이트를 다시 배포하지 않는다.** 올리는 길은 둘이다.

- **원고 파일**(아래 '새 호 내기'): 이 폴더의 `.md` 를 master 에 push 하면 `.github/workflows/issues.yml` 이 표에 올린다.
  그 push 에서 더하거나 고친 원고만 올린다.
- **표에 바로**(아래 '표에 바로 올리기'): Supabase Table Editor 나 SQL 로 한 줄 넣거나 고친다.

어느 쪽이든 쓸 때마다 `weekly_issue_revision` 에 그때의 내용이 한 줄 남고(정정 이력, 워크플로는 커밋 SHA 도 적는다),
표 트리거가 사이트 캐시를 바로 비운다('바로 반영하기').
홈 한 줄의 이름표는 발행 주가 이번 주일 때만 '이번 주 이슈'이고, 이번 주 호가 아직 안 나왔으면 '최근 이슈'로 나온다.

## 새 호 내기 · 고치기

1. 이 폴더에 파일을 더하거나(새 호) 고친다(정정). 커밋해서 master 에 push 한다.
2. Actions 의 '주간 이슈 올리기' 가 끝나면 표에 들어간 것이다. 실행 요약에 호마다 '본문 일치: 같음' 이 나와야 한다.
3. 표 트리거가 캐시를 비우므로 다음 방문 때 바뀐다('바로 반영하기' — 토큰이 없으면 각 호·목록 최대 5분, 홈 한 줄 최대 하루).

- 파일 이름이 곧 주소다: `2026-12-12.md` → `/issue/2026-12-12`. 영문 소문자·숫자·`-` 만 쓴다.
- 맨 위 `---` 사이의 머리말을 채운다.
  - `title`: 제목
  - `date`: 발행일(YYYY-MM-DD). 최신 호는 이 날짜로 고른다.
  - `period`: 다루는 기간(예: 12월 6일 ~ 12월 12일)
  - `summary`: 한두 문장 요약. 목록과 각 호에 나온다(홈 한 줄에는 제목만 나온다).
  - `draft: true` 면 표에는 들어가지만 사이트에는 나오지 않는다(공개 키는 발행된 호만 읽는다). 이미 나간 호를 내릴 때도 쓴다.
    초안 검토는 사이트가 아니라 원고 문서에서 한다.
- 파일을 지워도 표의 호는 지워지지 않는다(실수로 지워도 사이트에서 사라지지 않게). 내리려면 `draft: true`.
- 표에서 직접 고친 호는 **같은 이름의 원고를 다음에 push 할 때** 파일 내용으로 덮인다(다른 원고 push 로는 안 덮인다).
  원고가 있는 호는 원고를 고치는 편이 이력이 한곳에 남는다. 수동 실행(Run workflow)은 원고 전부를 다시 올린다.
- 본문은 마크다운의 일부만 읽는다: `##`·`###` 제목, 문단, `- ` 목록(앞에 공백 2칸을 두면 한 단계 안쪽), `1. ` 번호 목록,
  `> ` 인용, `**굵게**`, `[글자](https://주소)` 링크. 표·그림·HTML 은 그대로 글자로 나온다.
- 모양만 미리 확인: `cd collector && python issues.py check ../issues`
- 제목은 검색창에 칠 말로 쓴다. 이슈 글은 뉴스가 터진 주에 검색으로 들어오는 쪽이다 — 사건의 고유명사(사람·기관·법안 이름)를
  넣고('대법원장 탄핵소추' 보다 '조희대 대법원장 탄핵소추'), 표결이 있었으면 '표결'·'찬반' 같은 말을 붙인다. 주소는 파일 이름이라
  나간 호의 제목을 고쳐도 링크는 깨지지 않는다.
- 본문에 현직의 이름(세 글자 이상, 동명이인 없음)을 쓰면 각 호 아래 '이 글에 나온 사람의 기록' 에 그 사람 쪽 링크가 자동으로 붙는다
  (`web/src/lib/issue-people.ts`). 이름 바로 뒤에는 띄어쓰기나 호칭·조사(의원·원내대표·은·는…)가 와야 잡힌다.
- 쓰는 규칙(정치적 중립): 쟁점 → 확인된 사실 → 각 입장의 논리 → 아직 모르는 것 순서. 사실은 두 곳 이상에서 확인한 것만,
  한 곳에서만 확인한 내용에는 ⚠ 를 붙인다. 입장은 당사자의 말을 그대로 옮기고 평가하는 말을 쓰지 않는다.

## 표에 바로 올리기

Supabase 대시보드 → Table Editor → `weekly_issue` → Insert row. 원고 머리말과 같은 칸이다.

| 칸 | 넣을 것 |
|---|---|
| `slug` | 주소 `/issue/<slug>`. 영문 소문자·숫자·`-`(예: `2026-12-26`) |
| `title` | 제목 |
| `issue_date` | 발행일. 최신 호는 이 날짜로 고른다 |
| `period` · `summary` | 다루는 기간 · 한두 문장 요약(비워도 된다) |
| `body` | 본문 마크다운(아래 '본문은 마크다운의 일부만 읽는다') |
| `status` | `published` 면 바로 공개, `draft` 면 표에만 있고 사이트에는 안 나온다. **기본값이 `published`** 라 검토 전이면 `draft` 로 넣는다 |

`created_at`·`updated_at` 은 비워 둔다(자동). SQL 로는:

```sql
insert into weekly_issue (slug, title, issue_date, period, summary, body, status)
values ('2026-12-26', '제목', '2026-12-26', '12월 20일 ~ 12월 26일', '요약', $md$## 쟁점
본문…
$md$, 'draft');
update weekly_issue set status = 'published' where slug = '2026-12-26';   -- 검토가 끝나면 공개
```

호를 내릴 때는 지우지 말고 `status = 'draft'` 로 둔다(정정 이력이 남는다). 지우면 이력도 같이 지워진다.

## 바로 반영하기

읽기는 Vercel 캐시 태그 `issues` 에 묶여 있다(각 호·목록·사이트맵은 데이터 캐시, 홈은 CDN 캐시에 `Vercel-Cache-Tag`).
`weekly_issue` 가 바뀌면(워크플로든 표 직접이든) 트리거 `weekly_issue_purge` 가 pg_net 으로 Vercel API 를 불러 이 태그를
무효화하고, 다음 방문 때 새 내용으로 다시 그린다. 사이트 주소가 아니라 `api.vercel.com` 을 부르는 이유는 사이트에 Vercel
봇 보호(challenge)가 켜져 있어 DB 의 요청이 막히기 때문이다.

- **켜기(한 번)**: Vercel → Account Settings → Tokens 에서 팀 joon-dev 범위·만료일을 둔 토큰을 만들고, Supabase SQL 편집기에서
  `select vault.create_secret('<토큰>', 'vercel_cache_token');` (바꿀 때는 `vault.update_secret`). 토큰은 채팅·커밋에 적지 않는다.
- **토큰이 없으면** 트리거는 아무것도 하지 않는다. 그때 각 호·목록은 최대 5분(`revalidate = 300`), 홈 한 줄은 최대 하루,
  사이트맵은 최대 하루 뒤 바뀐다.
- 호출 결과 보기: `select status_code, content, created from net._http_response order by created desc limit 5;` (200 이면 됨)
- 손으로 비우기: `vercel cache invalidate --tag issues` (프로젝트 nureongso, production)

## 뉴스레터 구독과 발송

- 신청: `/issue` 목록과 각 호 아래의 폼에서만 받는다(홈에는 폼이 없다) → `/api/letter` → Supabase `letter_subscriber`(schema.sql '주간 이슈 뉴스레터').
  확인 메일의 링크를 눌러야 구독이 시작된다(이중 확인). 메일은 Gmail(SMTP)로 보낸다(Resend 는 is-a.dev 같은
  무료 공용 도메인을 받지 않는다). 실제 사이트에서는 `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_USER`(보내는 주소),
  `GMAIL_APP_PASSWORD`(그 계정의 앱 비밀번호) 가 모두 있어야 폼이 보인다. Gmail 은 하루 약 500통까지 보낸다.
- 발송: `collector/letter.py` 를 `.github/workflows/letter.yml` 이 매일 10:00 KST(와 토 20:00)에 돌린다.
  - 발행일이 오늘(KST)부터 7일 안인 `published` 호만 보낸다. 발송을 늦게 켜거나 새로 구독한 사람에게 지난 호가
    한꺼번에 가지 않는다(지난 호는 사이트 `/issue`). 그래서 **호를 표에 넣은 날부터 7일 안에** 나간다.
  - `confirmed_at is not null` 인 주소에만 보낸다. 보내기 전에 7일 지난 미확인 신청을 지운다.
  - 한 사람에게 한 호 한 통: `letter_log` (구독자, 호) 기본키. 보내기 전에 적고 실패하면 지운다(`digest_log` 와 같다).
  - 메일마다 해지 링크 `/letter?do=stop&t=<token>` 과 `List-Unsubscribe: <https://…/api/letter?do=stop&t=<token>>`,
    `List-Unsubscribe-Post: List-Unsubscribe=One-Click` 머리글. 제목은 `[누렁소검은소] <호 제목>`, 본문 아래에
    보낸 곳·연락처(`/privacy` 의 문의 페이지)·해지 링크.
  - Gmail 하루 약 500통: 최근 24시간 `letter_log` 가 `LETTER_DAILY`(기본 450 — 확인 메일 몫을 남긴다)에 닿거나
    Gmail 이 한도 오류(5.4.5·421·454)를 주면 멈추고 다음 실행이 남은 사람부터 잇는다.
  - 시크릿이나 `letter_log` 표가 없으면 건너뛰고 0 으로 끝난다(꺼진 상태).
  - 메일은 HTML 과 글 두 벌(multipart/alternative)이고 내용은 같다. HTML 양식은 `collector/letter_html.py` — 원고를
    `issue-md.ts` 와 같은 규칙으로 읽어 고정된 양식에 넣을 뿐 문장을 새로 만들지 않는다(사이트 글과 똑같다).
  - 보낼 내용 확인: `cd collector && dotenvx run -q -- .venv/bin/python letter.py --preview [slug] [--html 파일]`
    (쓰지도 보내지도 않는다. 받을 사람 수도 찍는다. `--html` 은 HTML 본문을 파일로 써서 브라우저로 본다). 테스트 `test_letter.py`, DB 점검 `supabase/letter.check.sql` 3).
- 켜는 순서(운영):
  1. Supabase SQL Editor 에서 `schema.sql` 의 '주간 이슈 뉴스레터: 구독' 덩어리(아직이면)와 '주간 이슈 뉴스레터: 발송 기록'
     덩어리만 실행한다. `weekly_issue.sql` 이 먼저 적용돼 있어야 한다(참조).
  2. `supabase/letter.check.sql` 을 파일 머리의 방법으로 돌려 RLS·기록을 확인한다(rollback 이라 남는 것이 없다).
  3. `letter.py --preview` 로 이번 호 메일과 받을 사람 수를 본다.
  4. GitHub 저장소 시크릿에 `GMAIL_USER`·`GMAIL_APP_PASSWORD` 를 등록한다(`DATABASE_URL` 은 이미 있다).
     웹(Vercel)에 넣은 것과 같은 계정·앱 비밀번호다. 이 순간부터 다음 정기 실행이 보낸다.
  5. Actions 에서 '주간 이슈 뉴스레터' 를 수동 실행하고 요약(보냄 수·최근 24시간)을 본다. 처음에는 본인 주소 하나만
     구독해 둔 상태로 돌려 받은 메일의 해지 단추·링크를 눌러 본다.
  - 끄려면 시크릿 둘 중 하나를 지운다(워크플로는 건너뛰고 초록불).
