"""issues.py 머리말 읽기. 실행: cd collector && python -m pytest test_issues.py"""

from pathlib import Path

import pytest

import issues


def test_parse_front_and_body():
    i = issues.parse("2026-12-12", "\ufeff---\r\ntitle: 제목: 부제\r\ndate: 2026-12-12\r\ndraft: true\r\n---\r\n본문\r\n")
    assert (i.title, i.date, i.period, i.summary, i.draft, i.status) == ("제목: 부제", "2026-12-12", "", "", True, "draft")
    assert i.body == "본문\n"


@pytest.mark.parametrize("slug,src", [
    ("README", "---\ntitle: a\ndate: 2026-12-12\n---\n"),
    ("2026-12-12", "제목 없음"),
    ("2026-12-12", "---\ntitle: a\ndate: 12월\n---\n"),
    ("2026-12-12", "---\ndate: 2026-12-12\n---\n"),
])
def test_parse_rejects(slug, src):
    with pytest.raises(ValueError):
        issues.parse(slug, src)


def test_published_issues_load():
    got = issues.load(Path(__file__).parent.parent / "issues")
    assert [i.slug for i in got][:2] == ["2026-12-12", "2026-12-19"]
    assert all(i.status == "published" and i.body.strip() for i in got)


def test_load_only_named_files():
    folder = Path(__file__).parent.parent / "issues"
    got = issues.load(folder, ["issues/2026-12-19.md", "issues/지운-원고.md", "issues/README.md"])
    assert [i.slug for i in got] == ["2026-12-19"]
