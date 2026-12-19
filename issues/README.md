# 주간 이슈

사이트(홈 맨 위 한 줄, `/issue`, 각 호, 사이트맵)는 DB 의 `weekly_issue` 표에서 읽는다(`web/src/lib/issue.ts`, 표 정의는
`supabase/weekly_issue.sql`). 이 폴더의 `.md` 가 그 표에 들어가는 원고다. **master 에 push 하면 `.github/workflows/issues.yml`
이 표에 올린다 — 사이트를 다시 배포하지 않는다.** 바뀐 호만 쓰고, 쓸 때마다 `weekly_issue_revision` 에 커밋 SHA 와 함께
그때의 내용이 한 줄 남는다(정정 이력).
홈 한 줄의 이름표는 발행 주가 이번 주일 때만 '이번 주 이슈'이고, 이번 주 호가 아직 안 나왔으면 '최근 이슈'로 나온다.

## 새 호 내기 · 고치기

1. 이 폴더에 파일을 더하거나(새 호) 고친다(정정). 커밋해서 master 에 push 한다.
2. Actions 의 '주간 이슈 올리기' 가 끝나면 표에 들어간 것이다. 실행 요약에 호마다 '본문 일치: 같음' 이 나와야 한다.
3. 페이지는 최대 1시간 뒤(홈 한 줄은 최대 하루 뒤) 바뀐다. 바로 보이게 하려면 아래 '바로 반영하기'.

- 파일 이름이 곧 주소다: `2026-12-12.md` → `/issue/2026-12-12`. 영문 소문자·숫자·`-` 만 쓴다.
- 맨 위 `---` 사이의 머리말을 채운다.
  - `title`: 제목
  - `date`: 발행일(YYYY-MM-DD). 최신 호는 이 날짜로 고른다.
  - `period`: 다루는 기간(예: 12월 6일 ~ 12월 12일)
  - `summary`: 한두 문장 요약. 목록과 각 호에 나온다(홈 한 줄에는 제목만 나온다).
  - `draft: true` 면 표에는 들어가지만 사이트에는 나오지 않는다(공개 키는 발행된 호만 읽는다). 이미 나간 호를 내릴 때도 쓴다.
    초안 검토는 사이트가 아니라 원고 문서에서 한다.
- 파일을 지워도 표의 호는 지워지지 않는다(실수로 지워도 사이트에서 사라지지 않게). 내리려면 `draft: true`.
- 표를 SQL 편집기에서 직접 고쳐도 되지만, 그 파일을 다음에 push 하면 파일 내용으로 덮인다. 고칠 때는 파일을 고친다.
- 본문은 마크다운의 일부만 읽는다: `##`·`###` 제목, 문단, `- ` 목록(앞에 공백 2칸을 두면 한 단계 안쪽), `1. ` 번호 목록,
  `> ` 인용, `**굵게**`, `[글자](https://주소)` 링크. 표·그림·HTML 은 그대로 글자로 나온다.
- 모양만 미리 확인: `cd collector && python issues.py check ../issues`
- 쓰는 규칙(정치적 중립): 쟁점 → 확인된 사실 → 각 입장의 논리 → 아직 모르는 것 순서. 사실은 두 곳 이상에서 확인한 것만,
  한 곳에서만 확인한 내용에는 ⚠ 를 붙인다. 입장은 당사자의 말을 그대로 옮기고 평가하는 말을 쓰지 않는다.

## 바로 반영하기

읽기는 Vercel 캐시 태그 `issues` 에 묶여 있다(각 호·목록·사이트맵은 데이터 캐시, 홈은 CDN 캐시에 `Vercel-Cache-Tag`).
워크플로가 끝난 뒤 이 태그를 무효화하면 다음 방문 때 다시 그린다.

- CLI: `vercel cache invalidate --tag issues` (프로젝트 nureongso, production)
- 또는 Vercel REST API `POST /v1/edge-cache/invalidate-by-tags` 에 `{"tags": ["issues"], "target": "production"}`

## 뉴스레터 구독과 발송

- 신청: `/issue` 목록과 각 호 아래의 폼에서만 받는다(홈에는 폼이 없다) → `/api/letter` → Supabase `letter_subscriber`(schema.sql '주간 이슈 뉴스레터').
  확인 메일의 링크를 눌러야 구독이 시작된다(이중 확인). 메일은 Gmail(SMTP)로 보낸다(Resend 는 is-a.dev 같은
  무료 공용 도메인을 받지 않는다). 실제 사이트에서는 `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_USER`(보내는 주소),
  `GMAIL_APP_PASSWORD`(그 계정의 앱 비밀번호) 가 모두 있어야 폼이 보인다. Gmail 은 하루 약 500통까지 보낸다.
- 발송은 아직 없다. 만들 때 지킬 것:
  - `confirmed_at is not null` 인 주소에만 보낸다. 보내기 전에 7일 지난 미확인 신청을 지운다.
  - 메일마다 해지 링크 `/letter?do=stop&t=<token>` 과 `List-Unsubscribe: <https://…/api/letter?do=stop&t=<token>>`,
    `List-Unsubscribe-Post: List-Unsubscribe=One-Click` 머리글을 단다.
  - 제목에 `[누렁소검은소]` 를 붙이고, 본문 아래에 보낸 곳과 연락처를 적는다(정보통신망법의 광고성 정보 표기와는
    별개로, 받는 사람이 누가 보냈는지 알 수 있게).
  - 같은 호를 두 번 보내지 않게 `digest_log` 처럼 (구독자, 호) 기록을 남긴다.
