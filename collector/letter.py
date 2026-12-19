#!/usr/bin/env python3
"""주간 이슈 뉴스레터 발송.

weekly_issue 표에서 발행된(status = 'published') 최근 호를, 구독을 확인한(confirmed_at is not null)
letter_subscriber 에게 Gmail(SMTP)로 보낸다. 구독 신청·확인·해지는 web/src/app/api/letter/route.ts.

- 한 사람에게 한 호 한 통: letter_log (구독자, 호) 기본키. 보내기 전에 적고 실패하면 지운다(digest.py 와 같다).
  매일 돌려도 된다(letter.yml).
- 보내는 호는 발행일이 오늘(KST)부터 RECENT_DAYS 안인 것만. 발송을 늦게 켜거나 새로 구독한 사람에게
  지난 호가 한꺼번에 몰려 가지 않게 한다 — 지난 호는 사이트 /issue 에 있다.
- Gmail 은 하루 약 500통. 최근 24시간 letter_log 가 DAILY 에 닿거나 Gmail 이 한도 오류(5.4.5 등)를 주면
  깨끗이 멈추고 남은 사람은 다음 실행이 잇는다. 재시도 루프를 넣지 않는다.
  확인 메일(web)도 같은 Gmail 계정을 쓰므로 DAILY 는 500 보다 낮게 둔다.
- 보내기 전에 7일 지난 미확인 신청을 지운다(letter_request 와 같은 조건).

    python letter.py                      # 보낼 호를 보낸다
    python letter.py --preview            # 다음에 보낼 메일을 찍기만 한다(쓰지도 보내지도 않는다)
    python letter.py --preview 2026-12-19 # 그 호의 메일을 찍는다
    python letter.py --preview --html /tmp/letter.html  # HTML 본문을 파일로 써서 브라우저로 본다

환경변수: DATABASE_URL, GMAIL_USER, GMAIL_APP_PASSWORD (--preview 는 DATABASE_URL 만)
         LETTER_DAILY (선택, 24시간에 보낼 최대 통수, 기본 450)
"""
from __future__ import annotations

import argparse
import os
import re
import smtplib
import sys
import time
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from zoneinfo import ZoneInfo

import psycopg

from letter_html import render_html

KST = ZoneInfo("Asia/Seoul")
SITE = "https://nureongso.joon.is-a.dev"
CONTACT = "https://joon.is-a.dev/contact?app=nureongso"  # /privacy 의 문의 페이지와 같다
NAME = "누렁소검은소"
RECENT_DAYS = 7
DAILY = int(os.getenv("LETTER_DAILY") or 450)


def due_since(today: date) -> date:
    """이 날 이후(포함) 발행된 호만 보낸다."""
    return today - timedelta(days=RECENT_DAYS - 1)


_LINK = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")
_BOLD = re.compile(r"\*\*(.+?)\*\*")
_HEAD = re.compile(r"^(#{2,3}) +(.*)$")


def plain(body: str) -> str:
    """원고 마크다운(web/src/lib/issue-md.ts 가 읽는 것)을 메일 본문 글로. 링크는 '글 (주소)', 굵게는 떼고,
    ## 제목은 ■, ### 은 ▸ 로. 목록·인용(> )은 글에서도 읽히므로 그대로 둔다."""
    out = []
    for line in body.replace("\r\n", "\n").split("\n"):
        h = _HEAD.match(line)
        if h:
            line = ("■ " if len(h.group(1)) == 2 else "▸ ") + h.group(2)
        line = _LINK.sub(lambda m: m.group(1) if m.group(1) == m.group(2) else f"{m.group(1)} ({m.group(2)})", line)
        out.append(_BOLD.sub(r"\1", line))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def stop_page(token: str) -> str:
    return f"{SITE}/letter?do=stop&t={token}"


def stop_post(token: str) -> str:
    """메일 앱의 '구독 해지' 단추가 바로 POST 하는 곳(RFC 8058). 본문 링크는 확인 화면(/letter)을 거친다."""
    return f"{SITE}/api/letter?do=stop&t={token}"


def render(issue: dict, token: str) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). issue 는 slug·title·issue_date·period·summary·body.
    메일 앱은 HTML 을 보여 주고, HTML 을 못 읽거나 끈 곳은 글 본문을 보여 준다. 둘의 내용은 같다."""
    url = f"{SITE}/issue/{issue['slug']}"
    subject = f"[{NAME}] {issue['title']}"
    head = [issue["title"]]
    if issue.get("period"):
        head.append(f"다루는 기간: {issue['period']}")
    if issue.get("summary"):
        head.append("")
        head.append(issue["summary"])
    text = "\n\n".join([
        "\n".join(head),
        f"사이트에서 읽기: {url}",
        plain(issue["body"]),
        "—",
        "\n".join([
            f"보낸 곳: {NAME} 주간 이슈 뉴스레터 ({SITE})",
            "이 주소로 구독을 신청하고 확인 링크를 눌러 받는 메일입니다.",
            f"연락: {CONTACT}",
            f"구독 해지: {stop_page(token)}",
        ]),
    ])
    return subject, text, render_html(issue, url, SITE, NAME, CONTACT, stop_page(token))


def message(sender: str, to: str, subject: str, text: str, html: str, token: str) -> EmailMessage:
    m = EmailMessage()
    m["From"] = formataddr((NAME, sender))
    m["To"] = to
    m["Subject"] = subject
    m["Message-ID"] = make_msgid(domain=sender.split("@")[-1])
    m["List-Unsubscribe"] = f"<{stop_post(token)}>"
    m["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    m.set_content(text)
    m.add_alternative(html, subtype="html")
    return m


class Quota(Exception):
    """Gmail 하루 한도. 그날은 멈추고 다음 실행에 맡긴다 — 재시도하지 않는다."""


def is_quota(e: smtplib.SMTPException) -> bool:
    """Gmail 한도 오류: '550 5.4.5 Daily user sending limit exceeded', '421 4.7.0 … rate'(잠시 막힘),
    '454 4.7.0 Too many login attempts'. 받는 쪽 주소 문제(550 5.1.1 등)는 그 사람만 실패로 센다."""
    code = getattr(e, "smtp_code", None)
    msg = getattr(e, "smtp_error", b"")
    msg = msg.decode(errors="replace") if isinstance(msg, bytes) else str(msg)
    if isinstance(e, smtplib.SMTPRecipientsRefused):
        codes = [(c, s.decode(errors="replace") if isinstance(s, bytes) else str(s)) for c, s in e.recipients.values()]
        return any(is_quota(smtplib.SMTPResponseException(c, s)) for c, s in codes)
    return "5.4.5" in msg or code in (421, 454) or ("limit" in msg.lower() and code in (550, 552))


class Mailer:
    """SMTP 연결 하나를 이어 쓴다. 끊기면 한 번 다시 붙는다."""

    def __init__(self, user: str, password: str):
        self.user, self.password, self.smtp = user, password, None

    def _open(self):
        s = smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30)
        s.login(self.user, self.password)
        self.smtp = s

    def send(self, m: EmailMessage) -> None:
        if self.smtp is None:
            self._open()
        try:
            self.smtp.send_message(m)
        except smtplib.SMTPServerDisconnected:
            self._open()
            self.smtp.send_message(m)

    def close(self):
        if self.smtp is not None:
            try:
                self.smtp.quit()
            except smtplib.SMTPException:
                pass


ISSUE_COLS = "slug, title, issue_date, period, summary, body"


def fetch_issues(cur, since: date, today: date) -> list[dict]:
    cur.execute(f"select {ISSUE_COLS} from weekly_issue where status = 'published'"
                " and issue_date between %s and %s order by issue_date, slug", (since, today))
    cols = [d.name for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


DUE_SQL = """
select s.id, s.email, s.token from letter_subscriber s
where s.confirmed_at is not null
  and not exists (select 1 from letter_log l where l.subscriber_id = s.id and l.slug = %s)
order by s.id
"""


def preview(dsn: str, slug: str | None, html_out: str | None = None) -> None:
    today = datetime.now(KST).date()
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        if slug:
            cur.execute(f"select {ISSUE_COLS} from weekly_issue where slug = %s", (slug,))
            cols = [d.name for d in cur.description]
            rows = [dict(zip(cols, r)) for r in cur.fetchall()]
            if not rows:
                sys.exit(f"{slug} 호가 없습니다.")
        else:
            rows = fetch_issues(cur, due_since(today), today)
            if not rows:
                print(f"{due_since(today)} ~ {today} 에 발행된 호가 없음 — 보내지 않는다")
                return
        has_log = cur.execute("select to_regclass('public.letter_log') is not null").fetchone()[0]
        for issue in rows:
            if has_log:
                n = len(cur.execute(DUE_SQL, (issue["slug"],)).fetchall())
                print(f"[{issue['slug']}] 받을 사람 {n}명")
            else:
                print(f"[{issue['slug']}] letter_log 표 없음(schema.sql '발송 기록' 적용 전)")
            subject, text, html = render(issue, "TOKEN")
            if html_out:
                with open(html_out, "w", encoding="utf-8") as f:
                    f.write(html)
                print(f"HTML 본문 → {html_out} (브라우저로 열어 본다)")
            print(f"Subject: {subject}\nList-Unsubscribe: <{stop_post('TOKEN')}>\n"
                  f"List-Unsubscribe-Post: List-Unsubscribe=One-Click\n\n{text}\n")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--preview", nargs="?", const="", metavar="slug",
                   help="보낼 메일을 찍기만 한다(slug 를 주면 그 호)")
    p.add_argument("--html", metavar="파일", help="--preview 와 함께: HTML 본문을 이 파일로 쓴다(마지막 호)")
    a = p.parse_args()
    dsn = os.environ.get("DATABASE_URL")
    if a.preview is not None:
        if not dsn:
            sys.exit("DATABASE_URL 이 없습니다. .env 를 확인하세요.")
        preview(dsn, a.preview or None, a.html)
        return

    user, password = os.environ.get("GMAIL_USER"), os.environ.get("GMAIL_APP_PASSWORD")
    # 켜기 전(운영 DB 적용·시크릿 등록 전)에는 꺼져 있다. 매일 빨간불이 뜨지 않게 0 으로 끝낸다.
    if not (dsn and user and password):
        print("[letter] DATABASE_URL·GMAIL_USER·GMAIL_APP_PASSWORD 가 없어 건너뜁니다(뉴스레터 발송 꺼짐)",
              file=sys.stderr)
        return
    today = datetime.now(KST).date()
    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute("select to_regclass('public.letter_log') is not null")
            if not cur.fetchone()[0]:
                print("[letter] letter_log 표가 없어 건너뜁니다(schema.sql '발송 기록' 적용 전)", file=sys.stderr)
                return
            # 확인하지 않은 신청은 7일 뒤 지운다. 확인 링크도 그때 끊긴다(letter_confirm).
            cur.execute("delete from letter_subscriber where confirmed_at is null"
                        " and coalesce(confirm_sent_at, created_at) < now() - interval '7 days'")
            issues = fetch_issues(cur, due_since(today), today)
            cur.execute("select count(*) from letter_log where sent_at > now() - interval '24 hours'")
            budget = DAILY - cur.fetchone()[0]
        conn.commit()
        if not issues:
            print(f"[letter] {due_since(today)} ~ {today} 에 발행된 호 없음", file=sys.stderr)
            return

        sent = failed = 0
        stopped = None
        mailer = Mailer(user, password)
        try:
            for issue in issues:
                with conn.cursor() as cur:
                    due = cur.execute(DUE_SQL, (issue["slug"],)).fetchall()
                for sid, email, token in due:
                    if budget <= 0:
                        stopped = f"24시간 {DAILY}통에 닿음"
                        break
                    with conn.cursor() as cur:
                        # 먼저 '보냄' 을 적고 보낸다. 겹친 실행이 있어도 한쪽만 적힌다(기본키).
                        cur.execute("insert into letter_log (subscriber_id, slug) values (%s, %s)"
                                    " on conflict do nothing returning 1", (sid, issue["slug"]))
                        claimed = cur.fetchone()
                    conn.commit()
                    if not claimed:
                        continue
                    budget -= 1
                    try:
                        mailer.send(message(user, email, *render(issue, str(token)), str(token)))
                        sent += 1
                    except (smtplib.SMTPException, OSError) as e:
                        # 못 보냈으면 적은 것을 지워 다음 실행이 다시 집게 한다.
                        with conn.cursor() as cur:
                            cur.execute("delete from letter_log where subscriber_id = %s and slug = %s",
                                        (sid, issue["slug"]))
                        conn.commit()
                        if isinstance(e, smtplib.SMTPAuthenticationError):
                            sys.exit(f"[letter] Gmail 로그인 실패: {e} — GMAIL_APP_PASSWORD 를 확인하세요")
                        if isinstance(e, smtplib.SMTPException) and is_quota(e):
                            stopped = f"Gmail 한도: {e}"
                            break
                        print(f"[letter] ! {sid}: {e}", file=sys.stderr)
                        failed += 1
                    time.sleep(0.5)  # Gmail 이 몰아 보내기를 스팸으로 보지 않게
                if stopped:
                    break
        finally:
            mailer.close()
    if stopped:
        print(f"[letter] {stopped} — 남은 사람은 다음 실행이 잇는다", file=sys.stderr)
    print(f"[letter] 호 {', '.join(i['slug'] for i in issues)} · 보냄 {sent} · 실패 {failed}", file=sys.stderr)
    # 성공한 것은 이미 적혔다. 그래도 초록불로 끝내면 못 받은 사람을 아무도 모른다.
    if failed:
        sys.exit(f"{failed}명에게 보내지 못했습니다. 다음 실행이 다시 시도합니다.")


if __name__ == "__main__":
    main()
