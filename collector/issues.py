"""주간 이슈 원고(issues/*.md)를 DB 의 weekly_issue 표에 올린다.

사이트는 이 표에서 읽으므로(web/src/lib/issue.ts) 새 호·정정이 배포 없이 반영된다.
master 에 push 하면 .github/workflows/issues.yml 이 돌린다. 쓰는 법은 issues/README.md.

  python issues.py sync ../issues                    폴더의 원고를 전부 올린다(내용이 다른 호만 실제로 쓴다)
  python issues.py sync ../issues 2026-12-19.md ...  그 원고만 올린다(워크플로는 push 에서 바뀐 파일만 넘긴다)
  python issues.py check ../issues                   DB 없이 원고 모양만 확인한다

머리말 읽는 규칙은 web/src/lib/issue-md.ts 의 splitFront 와 같다. 본문은 손대지 않고 그대로 넣는다 —
화면이 같은 파서(parseBody)로 읽으므로 파일일 때와 똑같이 보인다.
지운 파일의 호는 표에서 지우지 않는다(실수로 지워도 사이트에서 사라지지 않게). 내리려면 머리말에 draft: true.
표에 직접 넣거나 고친 호는 그 이름의 원고가 push 될 때만 덮인다 — 워크플로가 바뀐 원고만 넘기기 때문이다.

환경변수: DATABASE_URL (sync), ISSUE_SOURCE (선택, 이력에 남길 출처 — 워크플로는 커밋 SHA)
"""

from __future__ import annotations

import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path

SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
FRONT = re.compile(r"^---\n(.*?)\n---\n?(.*)\Z", re.S)
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


@dataclass(frozen=True)
class Issue:
    slug: str
    title: str
    date: str
    period: str
    summary: str
    body: str
    draft: bool

    @property
    def status(self) -> str:
        return "draft" if self.draft else "published"


def parse(slug: str, src: str) -> Issue:
    """splitFront 와 같은 규칙. 모양이 틀리면 ValueError (워크플로가 실패해서 알린다)."""
    if not SLUG.match(slug):
        raise ValueError(f"{slug}: 파일 이름은 영문 소문자·숫자·- 만 쓴다")
    m = FRONT.match(src.lstrip("\ufeff").replace("\r\n", "\n"))
    if not m:
        raise ValueError(f"{slug}: 맨 위 --- 머리말이 없다")
    kv: dict[str, str] = {}
    for line in m.group(1).split("\n"):
        i = line.find(":")
        if i > 0:
            kv[line[:i].strip()] = line[i + 1:].strip()
    if not kv.get("title"):
        raise ValueError(f"{slug}: title 이 없다")
    if not DATE.match(kv.get("date", "")):
        raise ValueError(f"{slug}: date 는 YYYY-MM-DD")
    return Issue(
        slug=slug, title=kv["title"], date=kv["date"], period=kv.get("period", ""),
        summary=kv.get("summary", ""), body=m.group(2), draft=kv.get("draft") == "true",
    )


def load(folder: Path, only: list[str] | None = None) -> list[Issue]:
    """only: 올릴 원고 파일 이름(경로 앞부분은 무시). None 이면 폴더 전부. 없는 파일(지운 원고)은 건너뛴다."""
    names = None if only is None else {Path(n).name for n in only}
    out = []
    for p in sorted(folder.glob("*.md")):
        if p.name == "README.md" or (names is not None and p.name not in names):
            continue
        out.append(parse(p.stem, p.read_text(encoding="utf-8")))
    return out


UPSERT = """
insert into weekly_issue (slug, title, issue_date, period, summary, body, status)
values (%(slug)s, %(title)s, %(date)s, %(period)s, %(summary)s, %(body)s, %(status)s)
on conflict (slug) do update set
  title = excluded.title, issue_date = excluded.issue_date, period = excluded.period,
  summary = excluded.summary, body = excluded.body, status = excluded.status, updated_at = now()
where (weekly_issue.title, weekly_issue.issue_date, weekly_issue.period, weekly_issue.summary,
       weekly_issue.body, weekly_issue.status)
  is distinct from
      (excluded.title, excluded.issue_date, excluded.period, excluded.summary, excluded.body, excluded.status)
returning slug, (xmax = 0) as inserted
"""


def sync(issues: list[Issue]) -> list[tuple[str, str]]:
    """바뀐 호만 쓴다. [(slug, '새 호'|'고침')] — 그대로인 호는 빠진다."""
    import psycopg

    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("DATABASE_URL 이 없습니다.")
    changed = []
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute("select set_config('app.issue_source', %s, true)", (os.environ.get("ISSUE_SOURCE", ""),))
        for i in issues:
            cur.execute(UPSERT, {**i.__dict__, "status": i.status})
            row = cur.fetchone()
            if row:
                changed.append((row[0], "새 호" if row[1] else "고침"))
    return changed


def main(argv: list[str]) -> None:
    if len(argv) < 3 or argv[1] not in ("sync", "check"):
        sys.exit(__doc__)
    issues = load(Path(argv[2]), argv[3:] or None)
    for i in issues:
        print(f"{i.slug}\t{i.status}\t{i.date}\t{i.title}")
    if argv[1] == "sync":
        changed = sync(issues)
        print("\n".join(f"{s}: {what}" for s, what in changed) or "바뀐 호 없음")


if __name__ == "__main__":
    main(sys.argv)
