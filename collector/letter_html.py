"""주간 이슈 뉴스레터의 HTML 본문. letter.py 가 글 본문과 함께 보낸다(multipart/alternative).

원고를 읽는 규칙은 web/src/lib/issue-md.ts 의 parseBody·inline 과 같다 — 제목(##·###), 문단, 목록(- · 1., 공백 2칸이 한 단계),
인용(>), **굵게**, [링크](https://…). 한쪽을 고치면 다른 쪽도. 원고 글자는 모두 이스케이프하고 고치지 않는다
(양식만 입히고 내용은 사이트와 똑같다 — 메일마다 문장을 새로 만들지 않는다).

메일 앱은 <style>·외부 CSS 를 지우거나 다르게 읽으므로 스타일은 전부 태그에 직접 단다. 폭 600px 표 한 장.
색은 사이트(web/src/app/globals.css)의 돌색(stone)에 누렁소의 노랑을 더했다.
"""
from __future__ import annotations

import re
from html import escape

FONT = ("-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','맑은 고딕',"
        "'Noto Sans KR',sans-serif")
INK = "#1c1917"      # 본문 글자 (--foreground)
MUTED = "#78716c"    # 흐린 글자 (--muted)
LINE = "#e7e5e4"     # 선 (--border)
PAPER = "#fafaf9"    # 바탕 (--background)
HEAD = "#292524"     # 머리 띠
YELLOW = "#eda100"   # 누렁소 (--viz-4)
LINK = "#2a78d6"     # 링크 (--viz-1)
WARN = "#d9480f"     # ⚠ 한 곳에서만 확인한 내용 표시

# ⚠ 는 메일 앱이 그림 글자(이모지)로 그리면 색이 안 먹는다. U+FE0E 로 글자 모양을 고정하고 색을 입힌다.
_WARN = re.compile("\u26a0\ufe0f?")
_WARN_HTML = (f'<span style="color:{WARN};font-weight:800;font-family:Arial,sans-serif" '
              f'title="한 곳에서만 확인한 내용">\u26a0\ufe0e</span>')

_INLINE = re.compile(r"\*\*(.+?)\*\*|\[([^\]]+)\]\((https?://[^\s)]+)\)")
_LIST = re.compile(r"^( *)(-|\d+\.) +(.*)$")
_HEAD = re.compile(r"^(#{2,3}) +(.*)$")


def inline(s: str) -> str:
    return _WARN.sub(lambda _: _WARN_HTML, _inline(s))


def _inline(s: str) -> str:
    out, last = [], 0
    for m in _INLINE.finditer(s):
        out.append(escape(s[last:m.start()]))
        if m.group(1) is not None:
            out.append(f'<strong style="color:{INK};font-weight:700">{escape(m.group(1))}</strong>')
        else:
            out.append(f'<a href="{escape(m.group(3))}" style="color:{LINK};text-decoration:underline">'
                       f'{escape(m.group(2))}</a>')
        last = m.end()
    out.append(escape(s[last:]))
    return "".join(out)


def parse(body: str) -> list:
    """issue-md.ts parseBody 와 같은 블록: ('h', level, text) · ('p', text) · ('quote', text) · ('list', ordered, items).
    items 는 [text, children(블록 목록)]."""
    blocks: list = []
    para: list[str] = []
    quote: list[str] = []
    stack: list[tuple[int, tuple]] = []

    def flush(keep_stack=False):
        nonlocal para, quote, stack
        if para:
            blocks.append(("p", " ".join(para)))
        if quote:
            blocks.append(("quote", " ".join(quote)))
        para, quote = [], []
        if not keep_stack:
            stack = []

    for raw in body.replace("\r\n", "\n").split("\n"):
        line = raw.rstrip()
        li = _LIST.match(line)
        if li:
            if para or quote:
                flush(keep_stack=True)
            depth, ordered = len(li.group(1)) // 2, li.group(2) != "-"
            while stack and stack[-1][0] > depth:
                stack.pop()
            item = [li.group(3), []]
            if stack and stack[-1][0] == depth:
                stack[-1][1][2].append(item)
            else:
                lst = ("list", ordered, [item])
                if stack:
                    stack[-1][1][2][-1][1].append(lst)
                else:
                    blocks.append(lst)
                stack.append((depth, lst))
            continue
        if line == "":
            flush()
            continue
        h = _HEAD.match(line)
        if h:
            flush()
            blocks.append(("h", len(h.group(1)), h.group(2)))
            continue
        if line.startswith(">"):
            if para or stack:
                flush()
            quote.append(re.sub(r"^> ?", "", line))
            continue
        if quote or stack:
            flush()
        para.append(line.strip())
    flush()
    return blocks


P = f"margin:0 0 16px;font-size:16px;line-height:1.75;color:{INK}"


def block_html(b) -> str:
    kind = b[0]
    if kind == "h" and b[1] == 2:
        return (f'<h2 style="margin:36px 0 14px;padding-top:20px;border-top:1px solid {LINE};'
                f'font-size:20px;line-height:1.4;font-weight:800;color:{INK}">{inline(b[2])}</h2>')
    if kind == "h":
        return f'<h3 style="margin:24px 0 10px;font-size:17px;line-height:1.45;font-weight:700;color:{INK}">{inline(b[2])}</h3>'
    if kind == "quote":
        return (f'<div style="margin:0 0 20px;padding:14px 16px;background:{PAPER};border-left:4px solid {YELLOW};'
                f'border-radius:4px;font-size:14px;line-height:1.7;color:{MUTED}">{inline(b[1])}</div>')
    if kind == "list":
        return list_html(b)
    # 굵게만 있는 문단(**장관 임명과 보이콧 결정**)은 소제목처럼 보인다 — 원고가 그렇게 쓴다.
    whole = re.fullmatch(r"\*\*(.+?)\*\*", b[1])
    if whole:
        return f'<p style="margin:22px 0 10px;font-size:16px;line-height:1.5;font-weight:700;color:{INK}">{escape(whole.group(1))}</p>'
    return f'<p style="{P}">{inline(b[1])}</p>'


def list_html(b) -> str:
    tag = "ol" if b[1] else "ul"
    items = "".join(
        f'<li style="margin:0 0 10px;font-size:16px;line-height:1.75;color:{INK}">{inline(t)}'
        f'{"".join(block_html(c) for c in children)}</li>'
        for t, children in b[2])
    return f'<{tag} style="margin:0 0 18px;padding-left:22px">{items}</{tag}>'


def render_html(issue: dict, url: str, site: str, name: str, contact: str, stop: str) -> str:
    """사이트에서 읽기 링크(url), 해지 확인 화면(stop) 을 받아 메일 한 통의 HTML 을 만든다."""
    body = "".join(block_html(b) for b in parse(issue["body"]))
    meta = " · ".join(filter(None, [str(issue.get("issue_date") or ""), issue.get("period") or ""]))
    summary = (f'<p style="margin:14px 0 0;font-size:15px;line-height:1.65;color:#e7e5e4">{escape(issue["summary"])}</p>'
               if issue.get("summary") else "")
    # 받은편지함 목록에 보이는 미리보기 글. 화면에는 숨긴다.
    pre = escape(issue.get("summary") or issue["title"])
    return f"""<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>{escape(issue["title"])}</title></head>
<body style="margin:0;padding:0;background:{PAPER};font-family:{FONT};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{pre}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:{PAPER}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid {LINE};border-radius:12px;overflow:hidden">
<tr><td style="background:{HEAD};padding:32px 32px 30px">
<p style="margin:0 0 18px;font-size:13px;font-weight:700;letter-spacing:0.02em;color:{YELLOW}">
<a href="{escape(site)}" style="color:{YELLOW};text-decoration:none">{escape(name)}</a>
<span style="color:#a8a29e;font-weight:400"> · 주간 이슈</span></p>
<h1 style="margin:0;font-size:25px;line-height:1.38;font-weight:800;color:#ffffff">{escape(issue["title"])}</h1>
{summary}
<p style="margin:18px 0 0;font-size:13px;color:#a8a29e">{escape(meta)}</p>
</td></tr>
<tr><td style="padding:32px 32px 8px">
{body}
</td></tr>
<tr><td align="center" style="padding:8px 32px 36px">
<a href="{escape(url)}" style="display:inline-block;padding:13px 26px;background:{INK};border-radius:8px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">사이트에서 읽기</a>
</td></tr>
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td style="padding:20px 24px;font-size:12px;line-height:1.7;color:{MUTED}">
보낸 곳: <a href="{escape(site)}" style="color:{MUTED}">{escape(name)}</a> 주간 이슈 뉴스레터<br>
이 주소로 구독을 신청하고 확인 링크를 눌러 받는 메일입니다.<br>
연락: <a href="{escape(contact)}" style="color:{MUTED}">{escape(contact)}</a><br>
<a href="{escape(stop)}" style="color:{MUTED}">구독 해지</a>
</td></tr>
</table>
</td></tr></table>
</body></html>"""
