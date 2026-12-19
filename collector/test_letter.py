"""letter.py 의 원고→본문, 해지 머리글, 보낼 호 기간, Gmail 한도 판별. 네트워크·DB 없이 돈다."""
import os
import smtplib
import subprocess
import sys
from datetime import date

import letter

# issues/2026-12-19.md 실측 모양을 줄인 것
ISSUE = {
    "slug": "2026-12-19",
    "title": "탄핵 이후 멈춘 국회: 국민의힘 의사일정 보이콧과 장외투쟁",
    "issue_date": date(2026, 12, 19),
    "period": "12월 13일 ~ 12월 19일",
    "summary": "국민의힘이 12월 임시국회 일정을 전면 거부하고 장외투쟁에 나섰습니다.",
    "body": (
        "> 이 글은 쟁점, 확인된 사실, 각 입장의 논리, 아직 모르는 것 순서로 씁니다.\n\n"
        "**한 줄 요약:** 대법원장 탄핵소추안 가결(12월 10일) 뒤 국민의힘은 국회 일정을 전면 거부했습니다.\n\n"
        "## 먼저 알아두기: 국회는 어떻게 멈추고, 어떻게 움직이나\n\n"
        "- **임시국회:** 헌법 제47조에 따라 한 번에 30일을 넘길 수 없습니다.\n"
        "- **지난주와의 연결:** 파면 여부는 헌법재판소가 결정합니다. "
        "([지난 12월 12일 호](https://nureongso.joon.is-a.dev/issue/2026-12-12))\n\n\n\n"
        "### 장관 임명과 보이콧 결정\n"
        "출처 https://example.com/a 와 [https://example.com/b](https://example.com/b)\n"
    ),
}


def test_plain():
    t = letter.plain(ISSUE["body"])
    assert "**" not in t and "##" not in t
    assert "한 줄 요약: 대법원장" in t
    assert "■ 먼저 알아두기: 국회는 어떻게 멈추고, 어떻게 움직이나" in t
    assert "▸ 장관 임명과 보이콧 결정" in t
    assert "- 임시국회: 헌법 제47조" in t
    assert "(지난 12월 12일 호 (https://nureongso.joon.is-a.dev/issue/2026-12-12))" in t
    # 글과 주소가 같은 링크는 한 번만
    assert "와 https://example.com/b" in t and "(https://example.com/b)" not in t
    assert t.startswith("> 이 글은")  # 인용은 그대로
    assert "\n\n\n" not in t


def test_render():
    subject, text, _ = letter.render(ISSUE, "11111111-2222-3333-4444-555555555555")
    assert subject == "[누렁소검은소] 탄핵 이후 멈춘 국회: 국민의힘 의사일정 보이콧과 장외투쟁"
    assert "다루는 기간: 12월 13일 ~ 12월 19일" in text
    assert "사이트에서 읽기: https://nureongso.joon.is-a.dev/issue/2026-12-19" in text
    tail = text.split("\n—\n")[-1]
    assert "보낸 곳: 누렁소검은소" in tail
    assert "연락: https://joon.is-a.dev/contact?app=nureongso" in tail
    assert tail.endswith("구독 해지: https://nureongso.joon.is-a.dev/letter?do=stop&t=11111111-2222-3333-4444-555555555555")
    # 기간·요약이 비어도 빈 줄만 남지 않는다
    _, t2, _ = letter.render({**ISSUE, "period": "", "summary": ""}, "T")
    assert t2.startswith(ISSUE["title"] + "\n\n사이트에서 읽기")


def test_message_headers():
    tok = "11111111-2222-3333-4444-555555555555"
    m = letter.message("sender@gmail.com", "reader@example.com", *letter.render(ISSUE, tok), tok)
    assert m["List-Unsubscribe"] == f"<https://nureongso.joon.is-a.dev/api/letter?do=stop&t={tok}>"
    assert m["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert m["Subject"].startswith("[누렁소검은소]")
    assert "sender@gmail.com" in m["From"] and m["To"] == "reader@example.com"
    assert m["Message-ID"].endswith("@gmail.com>")
    assert m.get_content_type() == "multipart/alternative"
    text, html = (part.get_content() for part in m.iter_parts())
    assert "구독 해지:" in text
    assert html.lstrip().startswith("<!DOCTYPE html>")


def test_html():
    import letter_html
    tok = "11111111-2222-3333-4444-555555555555"
    _, _, html = letter.render({**ISSUE, "title": "<script>x</script> & 국회"}, tok)
    # 원고 글자는 이스케이프한다
    assert "<script>x" not in html and "&lt;script&gt;x&lt;/script&gt; &amp; 국회" in html
    assert "<h2 " in html and "먼저 알아두기: 국회는 어떻게 멈추고, 어떻게 움직이나</h2>" in html
    assert "장관 임명과 보이콧 결정</h3>" in html
    assert '<a href="https://nureongso.joon.is-a.dev/issue/2026-12-12"' in html
    assert "<strong" in html and "**" not in html
    assert "사이트에서 읽기" in html and 'href="https://nureongso.joon.is-a.dev/issue/2026-12-19"' in html
    assert f'href="https://nureongso.joon.is-a.dev/letter?do=stop&amp;t={tok}"' in html
    assert "보낸 곳:" in html and "https://joon.is-a.dev/contact?app=nureongso" in html
    # 목록: issue-md.ts 와 같이 공백 2칸이 한 단계, 번호 목록은 ol
    b = letter_html.parse("- 가\n  - 나\n- 다\n\n1. 하나\n2. 둘\n\n> 인용 **굵게**\n\n**소제목**\n문단 [링크](javascript:alert(1))")
    assert b[0] == ("list", False, [["가", [("list", False, [["나", []]])]], ["다", []]])
    assert b[1] == ("list", True, [["하나", []], ["둘", []]])
    assert b[2] == ("quote", "인용 **굵게**")
    assert b[3] == ("p", "**소제목** 문단 [링크](javascript:alert(1))")
    # http(s) 아닌 링크는 링크가 되지 않는다
    assert "<a" not in letter_html.inline("[링크](javascript:alert(1))")
    # ⚠ (한 곳에서만 확인)는 경고 색으로. 그림 글자 변형(U+FE0F)도 같다
    w = letter_html.inline("관측이 있으나 ⚠ 한 매체의 익명 관측입니다. **⚠️ 굵게**")
    assert w.count('color:#d9480f') == 2 and "\ufe0f" not in w


def test_due_since():
    # 오늘 포함 7일: 토요일 발행 호는 다음 금요일까지 보낼 대상이다.
    assert letter.due_since(date(2026, 12, 19)) == date(2026, 12, 13)
    assert letter.due_since(date(2026, 12, 25)) == date(2026, 12, 19)
    assert letter.due_since(date(2026, 12, 26)) == date(2026, 12, 20)


def test_is_quota():
    E = smtplib.SMTPResponseException
    assert letter.is_quota(smtplib.SMTPDataError(550, b"5.4.5 Daily user sending limit exceeded. For more information"))
    assert letter.is_quota(smtplib.SMTPSenderRefused(550, b"5.4.5 Daily user sending quota exceeded.", "a@gmail.com"))
    assert letter.is_quota(E(421, b"4.7.0 Try again later, closing connection."))
    assert letter.is_quota(E(454, b"4.7.0 Too many login attempts, please try again later."))
    # 받는 사람 주소 문제는 한도가 아니다 — 그 사람만 실패
    assert not letter.is_quota(smtplib.SMTPRecipientsRefused(
        {"x@example.com": (550, b"5.1.1 The email account that you tried to reach does not exist.")}))
    assert letter.is_quota(smtplib.SMTPRecipientsRefused(
        {"x@example.com": (550, b"5.4.5 Daily user sending limit exceeded.")}))


def test_skip_without_secrets():
    # 시크릿이 없으면 건너뛰고 0 으로 끝난다(워크플로가 매일 빨간불이 되지 않게).
    env = {k: v for k, v in os.environ.items() if k not in ("GMAIL_USER", "GMAIL_APP_PASSWORD", "DATABASE_URL")}
    r = subprocess.run([sys.executable, "letter.py"], env=env, capture_output=True, text=True,
                       cwd=os.path.dirname(os.path.abspath(__file__)))
    assert r.returncode == 0, r.stderr
    assert "건너뜁니다" in r.stderr


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f()
    print("ok")
