#!/usr/bin/env python3
"""중앙선거관리위원회 수집기 — 모든 선출직의 당선인·출마이력·공약.

사용:
    python nec.py elections                  # 역대 선거 목록 (192건: 선거 x 선거종류)
    python nec.py winners --office 시도지사    # 당선인 + 출마이력
    python nec.py winners --all              # 지원 직위 전부
    python nec.py candidates --office 시도지사  # 낙선자까지 전체 후보
    python nec.py ballots --office 시도지사     # 개표 결과로 득표수·득표율 채우기
    python nec.py pledges --office 교육감      # 공약 (공약 API 지원 직위만)
    python nec.py all

환경변수: DATABASE_URL, DATA_GO_KR_KEY
    키 발급: https://www.data.go.kr 로그인 > 아래 5개 API 각각 '활용신청'
      중앙선거관리위원회_선거 코드 정보 / 당선인 정보 / 후보자 정보 / 선거공약 정보
      / 투·개표 정보
    자동승인이라 신청 즉시 쓸 수 있다. 인코딩 키든 디코딩 키든 그대로 넣으면 된다.

국회의원은 열린국회정보(ingest.py)가 의정활동까지 주므로 여기서는 출마 이력만 쓴다.
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

import httpx
import psycopg

from ingest import d, get_json, upsert

BASE = "https://apis.data.go.kr/9760000"

# 포털은 '인코딩 키'(%2B 등이 든 것)와 '디코딩 키'를 둘 다 보여준다.
# httpx 가 params 를 다시 인코딩하므로 인코딩 키를 그대로 주면 이중 인코딩돼
# SERVICE_KEY_IS_NOT_REGISTERED_ERROR 가 난다. 받은 게 어느 쪽이든 원문으로 되돌린다.
KEY = os.getenv("DATA_GO_KR_KEY") or None
if KEY and "%" in KEY:
    KEY = unquote(KEY)

OPS = {
    "sg_code": f"{BASE}/CommonCodeService/getCommonSgCodeList",
    "winner": f"{BASE}/WinnerInfoInqireService2/getWinnerInfoInqire",
    "candidate": f"{BASE}/PofelcddInfoInqireService/getPofelcddRegistSttusInfoInqire",
    "pledge": f"{BASE}/ElecPrmsInfoInqireService/getCnddtElecPrmsInfoInqire",
    "ballot": f"{BASE}/VoteXmntckInfoInqireService2/getXmntckSttusInfoInqire",
}

# data.nec.go.kr LOD 전수 대조로 확인한 선거종류코드.
SG_TYPES = {
    "1": ("대통령", True),
    "2": ("국회의원", False),
    "3": ("시도지사", True),
    "4": ("구시군의장", True),
    "5": ("시도의원", False),
    "6": ("구시군의원", False),
    "7": ("국회의원비례대표", False),
    "8": ("시도의원비례대표", False),
    "9": ("구시군의원비례대표", False),
    "10": ("교육의원", False),
    "11": ("교육감", True),
}
# 선거공약서 제출 대상 = 선거공약 API 가 공약을 주는 직위. 나머지는 선거공보 PDF 뿐.
PLEDGE_TYPES = {c for c, (_, has) in SG_TYPES.items() if has}
OFFICE_CODE = {name: code for code, (name, _) in SG_TYPES.items()}

# 비례대표는 별도 선거로 치러지지만 당선되면 같은 직위다. 화면에서는 하나로 묶는다.
OFFICE_GROUP = {"국회의원비례대표": "국회의원", "시도의원비례대표": "시도의원",
                "구시군의원비례대표": "구시군의원"}
PROPORTIONAL = {"7", "8", "9"}
# 시도의원비례대표는 전국 지방선거에서만 뽑는다(2006~2026 실측, 재보궐에는 없다).
# 이 코드가 있는 선거일 = 단체장·교육감 전원의 임기가 새로 시작하는 선거.
TERM_CODE = "8"


def office_of(code: str) -> str:
    name = SG_TYPES.get(code, ("기타", False))[0]
    return OFFICE_GROUP.get(name, name)


def fetch(op: str, **params) -> list[dict]:
    """페이지를 돌며 전체 row 를 모은다. 데이터 없음(INFO-200 류)은 빈 리스트."""
    if not KEY:
        raise RuntimeError(
            "DATA_GO_KR_KEY 가 필요합니다. https://www.data.go.kr 에서 선관위 API 5종을"
            " 활용신청(자동승인)하고 일반 인증키(Decoding)를 .env 에 넣으세요."
        )
    url = OPS[op]
    out: list[dict] = []
    page = 1
    with httpx.Client(timeout=60, headers={"User-Agent": "nureongso/0.1"}) as c:
        while True:
            q = {"serviceKey": KEY, "resultType": "json", "pageNo": page,
                 "numOfRows": 100, **params}
            # 선관위 API 는 끊김이 잦다. 5, 10, 20, 40초를 쉬며 다섯 번까지 해 본다.
            data = get_json(c, url, q, tries=5, what=f"{op} {params}")

            rows, total = parse(data, op, params)
            if rows is None:  # 데이터 없음
                return []
            out.extend(rows)
            if len(out) >= total or not rows:
                break
            page += 1
    return out


def parse(data: dict, op: str, params: dict) -> tuple[list[dict] | None, int]:
    """공공데이터포털 표준 응답 껍데기를 벗긴다. (rows, 총건수). 데이터 없음이면 (None, 0).

    실제 형태: {"response": {"header": {"resultCode": "INFO-00"},
                             "body": {"items": {"item": [...]}, "totalCount": N}}}
    """
    if "OpenAPI_ServiceResponse" in data:  # 인증·경로 오류는 이 껍데기로 온다
        m = data["OpenAPI_ServiceResponse"]["cmmMsgHeader"]
        raise RuntimeError(f"{op}: {m.get('errMsg')} ({m.get('returnAuthMsg')})")

    r = data.get("response")
    if r is None:
        raise RuntimeError(f"{op} {params}: 예상치 못한 응답 {list(data)[:5]}")
    code = str(r.get("header", {}).get("resultCode", ""))
    if code.startswith("INFO-0") and code != "INFO-00":
        return None, 0  # INFO-03 등 = 해당 조건에 데이터 없음
    if not code.startswith("INFO-00"):
        raise RuntimeError(f"{op} {params}: {code} {r.get('header', {}).get('resultMsg')}")

    body = r.get("body") or {}
    items = body.get("items")
    rows = items.get("item") if isinstance(items, dict) else items
    if isinstance(rows, dict):  # 1건이면 리스트가 아니라 객체로 온다
        rows = [rows]
    return rows or [], int(body.get("totalCount") or 0)


# --------------------------------------------------------------------------- 선거


def ingest_elections(cur) -> int:
    rows = fetch("sg_code")
    out = []
    for r in rows:
        code = d(r.get("sgTypecode"))
        out.append((
            d(r.get("sgId")), code, d(r.get("sgName")), d(r.get("sgVotedate")),
            office_of(code),
        ))
    upsert(cur, "election", ["sg_id", "sg_typecode", "name", "vote_date", "office"],
           out, "sg_id,sg_typecode")
    return len(out)


def elections_for(cur, office: str) -> list[str]:
    code = OFFICE_CODE[office]
    cur.execute("select sg_id from election where sg_typecode = %s", (code,))
    return held([r[0] for r in cur.fetchall()])


def held(sg_ids: list[str], today: str | None = None) -> list[str]:
    """이미 치른 선거만, 최근 것부터. sg_id 는 투표일(YYYYMMDD)이다.

    선관위는 재보궐을 몇 달 앞서 목록에 올린다. 2026-12-08 에 2027-04-07 구시군의장
    재보궐이 들어오자 '최근 선거' 가 당선인 0명인 그 선거가 됐고, 현직 227명이 전부
    내려갔다. 투표 당일도 아직 당선인이 없으니 뺀다.
    """
    today = today or datetime.now(timezone(timedelta(hours=9))).strftime("%Y%m%d")
    return sorted((s for s in sg_ids if s < today), reverse=True)


# --------------------------------------------------------------------------- 당선인


def ingest_winners(cur, office: str, latest_only: bool = False) -> int:
    code = OFFICE_CODE[office]
    sg_ids = elections_for(cur, office)
    if latest_only:
        sg_ids = sg_ids[:1]
    if not sg_ids:
        print(f"  {office}: 해당 선거가 없습니다. 먼저 `nec.py elections` 를 실행하세요.",
              file=sys.stderr)
        return 0

    total = 0
    for sg_id in sg_ids:
        rows = fetch("winner", sgId=sg_id, sgTypecode=code)
        if not rows:
            continue
        cands = []
        for r in rows:
            # 당선자의 득표수 0 은 '0표를 받았다' 가 아니라 '셀 개표가 없었다' 는 뜻이다.
            # 무투표당선(단독 출마)과 비례대표(정당 명부로 당선)가 여기 해당한다.
            # 그대로 두면 화면에 '득표율 0%' 로 나가 거짓말이 된다. 모르는 건 비운다.
            votes, rate = num(r.get("dugsu")), num(r.get("dugyul"))
            if not votes:
                votes = rate = None
            cands.append((
                d(r.get("sgId")), code, office_of(code), d(r.get("huboid")),
                d(r.get("name")), birth_of(r.get("birthday")),
                d(r.get("jdName")), d(r.get("sggName")), d(r.get("sdName")),
                d(r.get("wiwName")), d(r.get("giho")),
                votes, rate,
                d(r.get("job")), d(r.get("edu")),
                " / ".join(x for x in [d(r.get("career1")), d(r.get("career2"))] if x),
                True,
            ))
        upsert(
            cur, "candidacy",
            ["election_id", "sg_typecode", "office", "huboid", "name", "birth",
             "party", "district", "sd_name", "wiw_name", "giho", "votes", "vote_rate",
             "job", "edu", "career", "elected"],
            cands, "election_id,sg_typecode,huboid",
        )
        # 가장 최근 선거의 당선인만 현직이다. 과거 선거는 이력으로만 남긴다.
        register_members(cur, sg_id, code, current=(sg_id == sg_ids[0]))
        total += len(cands)
        print(f"  {office} {sg_id}: {len(cands)}명", file=sys.stderr)
    sync_office(cur)
    up, down = sync_incumbent(cur)
    if up:
        print(f"  현직인데 빠져 있던 {up}명 현직 표시", file=sys.stderr)
    if down:
        print(f"  임기 끝난 {down}명 현직 해제", file=sys.stderr)
    return total


# --------------------------------------------------------------------------- 후보자


def ingest_candidates(cur, office: str, latest_only: bool = True) -> int:
    """낙선자를 포함한 전체 후보. '누구와 붙어서 이겼나' 를 보여주기 위한 것이다.

    이 API 에는 득표수·득표율이 없다(실측 확인). 그건 ingest_ballots 가 개표 정보
    API 에서 따로 채운다. 그래서 이 단계 뒤에 ballots 를 돌려야 한다.

    이미 들어와 있는 당선인 행은 건드리지 않는다(update=False). 당선인 행에는
    득표수와 member_code 가 붙어 있는데 여기 데이터로 덮으면 그게 날아간다.
    """
    code = OFFICE_CODE[office]
    sg_ids = elections_for(cur, office)
    if latest_only:
        sg_ids = sg_ids[:1]
    if not sg_ids:
        print(f"  {office}: 해당 선거가 없습니다. 먼저 `nec.py elections` 를 실행하세요.",
              file=sys.stderr)
        return 0

    total = 0
    for sg_id in sg_ids:
        rows = fetch("candidate", sgId=sg_id, sgTypecode=code)
        if not rows:
            continue
        cands = [(
            d(r.get("sgId")), code, office_of(code), d(r.get("huboid")),
            d(r.get("name")), birth_of(r.get("birthday")),
            d(r.get("jdName")), d(r.get("sggName")), d(r.get("sdName")),
            d(r.get("wiwName")), d(r.get("giho")),
            d(r.get("job")), d(r.get("edu")),
            " / ".join(x for x in [d(r.get("career1")), d(r.get("career2"))] if x),
            False,
        ) for r in rows]
        upsert(
            cur, "candidacy",
            ["election_id", "sg_typecode", "office", "huboid", "name", "birth",
             "party", "district", "sd_name", "wiw_name", "giho",
             "job", "edu", "career", "elected"],
            cands, "election_id,sg_typecode,huboid", update=False,
        )
        total += len(cands)
        print(f"  {office} {sg_id}: 후보 {len(cands)}명", file=sys.stderr)
    n = link_candidacy(cur)
    if n:
        print(f"  낙선자 {n}명을 기존 인물과 연결", file=sys.stderr)
    return total


def link_candidacy(cur) -> int:
    """낙선 기록을 이미 있는 인물과 잇는다.

    register_members 는 당선인 수집(winners) 때 도는데, 그때는 낙선자 행이 아직
    없다. 그래서 낙선 기록에는 member_code 가 안 붙어 있었다 (실측: 11,682명 중
    438명만). 화면에서는 경쟁자 이름을 눌러 그 사람 페이지로 갈 수 있어야 하는데,
    박정하 의원처럼 지금 현직인 사람도 2020년 낙선 행이 안 붙어 링크가 죽었다.

    없는 사람을 새로 만들지는 않는다. 한 번 낙선하고 만 사람까지 인물로 올리면
    빈 페이지가 1만 장 생긴다. 이미 페이지가 있는 사람만 잇는다.
    """
    cur.execute(
        "update candidacy c set member_code = m.code from member m"
        " where c.member_code is null and c.name = m.name and c.birth = m.birth"
    )
    return cur.rowcount


# --------------------------------------------------------------------------- 개표


def ingest_ballots(cur, office: str, latest_only: bool = True) -> int:
    """개표 결과로 낙선자의 득표수·득표율을 채운다.

    후보자 API 에는 득표 항목이 아예 없고 당선인 API 에만 있다. 그래서 '누구와 붙어
    얼마 차로 이겼나' 가 당선자 숫자 하나만 뜨고 나머지는 빈칸이었다.

    응답은 한 지역구가 한 행이고 후보 50명이 hbj01..50 / dugsu01..50 으로 옆으로
    누워 있다. 그걸 세로로 편다.

    득표율은 저장된 값이 아니라 득표수 ÷ 유효투표수다. 당선인 API 의 dugyul 과
    소수 둘째 자리까지 같은 것을 확인했다 (곽상언 44713/87809 = 50.92).

    행 고르기: 한 지역구가 wiwName 별로 쪼개져 여러 번 나오고 맨 위에 '합계' 행이
    있다. 합계만 쓴다. 전국 롤업은 sdName 까지 '합계' 라 그걸로 걸러낸다 — 안 걸면
    종로구 득표가 두 번 들어간다.
    """
    code = OFFICE_CODE[office]
    # 선거 목록을 election 이 아니라 candidacy 에서 뽑는다. 붙일 후보가 없는 선거를
    # 부르면 응답 수백 건을 받아 한 행도 못 쓰고 버린다 (국회의원은 1992년부터 20회다).
    cur.execute(
        "select distinct election_id from candidacy where sg_typecode = %s"
        " order by election_id desc", (code,)
    )
    sg_ids = [r[0] for r in cur.fetchall()]
    if latest_only:
        sg_ids = sg_ids[:1]

    total = 0
    for sg_id in sg_ids:
        rows = fetch("ballot", sgId=sg_id, sgTypecode=code)
        vals = []
        for r in rows:
            if d(r.get("wiwName")) != "합계" or d(r.get("sdName")) == "합계":
                continue
            valid = num(r.get("yutusu")) or 0
            for i in range(1, 51):
                name = d(r.get(f"hbj{i:02d}"))
                if not name:
                    continue
                votes = num(r.get(f"dugsu{i:02d}"))
                if votes is None:
                    continue
                vals.append((
                    votes, round(votes / valid * 100, 2) if valid else None,
                    sg_id, code, d(r.get("sdName")), d(r.get("sggName")), name,
                ))
        if not vals:
            continue
        # 이름은 한 지역구 안에서 유일하다. 시도까지 봐야 하는 건 '남구' 처럼 이름이
        # 겹치는 기초자치단체 때문이다.
        cur.executemany(
            "update candidacy set votes = %s, vote_rate = %s"
            " where election_id = %s and sg_typecode = %s"
            "   and sd_name = %s and district = %s and name = %s",
            vals,
        )
        total += len(vals)
        print(f"  {office} {sg_id}: 득표 {len(vals)}건", file=sys.stderr)
    return total


def sync_office(cur) -> None:
    """member 의 현재 직위·정당·지역구를 '가장 최근 당선된 선거' 기준으로 맞춘다.

    수집 순서에 의존하지 않는다. 국회의원이었다가 단체장이 된 사람은 단체장으로 바뀐다.

    등록(register_members)은 빈 칸만 채우므로 이미 있는 사람의 정당·지역구를 덮지
    않는다. 그래서 여기서 따로 맞춰야 한다. 안 그러면 오세훈이 16대 의원 시절인
    '한나라당 · 강남구을' 로 남는다.

    현직 국회의원은 열린국회정보 현역 API 쪽이 더 최신(임기 중 당적 변경 반영)이라
    정당·지역구를 건드리지 않는다.
    """
    cur.execute("""
        with latest as (
          select distinct on (member_code) member_code, office, party, district
          from candidacy
          where elected and member_code is not null and office is not null
          order by member_code, election_id desc
        )
        update member m
        set office   = c.office,
            party    = case when c.office <> '국회의원' then c.party    else m.party    end,
            district = case when c.office <> '국회의원' then c.district else m.district end
        from latest c
        where c.member_code = m.code
          and (m.office is distinct from c.office
               or (c.office <> '국회의원'
                   and (m.party is distinct from c.party
                        or m.district is distinct from c.district)))
    """)


def incumbents(wins: list[tuple], terms: set[str]) -> set[str]:
    """당선 기록에서 지금 현직인 member_code 만 고른다.

    wins 는 (sg_id, office, sd_name, district, member_code), terms 는 전국 지방선거 sg_id.

    직위마다 '당선인이 들어온 마지막 전국 지방선거' 부터 보고, 그 안에서 지역(시도+시군구)별
    가장 최근 당선자를 현직으로 본다. 재보궐은 치른 지역만 바뀌고 나머지는 그대로 남는다.
    - 지역별 최근만 보면 안 된다. 시도 이름이 바뀌어(강원도 → 강원특별자치도, 군위군은 경북 →
      대구) 지난 임기 당선자가 옛 이름으로 되살아난다.
    - 시도까지 봐야 한다. '남구' 구청장은 여럿이다.
    - 당선인이 없는 선거는 기준이 되지 못한다. 아직 안 치렀거나 집계 전이다.
    """
    start: dict[str, str] = {}
    for sg_id, office, *_ in wins:
        if sg_id in terms:
            start[office] = max(sg_id, start.get(office, ""))
    seats: dict[tuple, tuple[str, set[str]]] = {}
    for sg_id, office, sd, district, code in wins:
        if sg_id < start.get(office, ""):
            continue
        seat = (office, sd, district)
        last, codes = seats.get(seat, ("", set()))
        if sg_id > last:
            seats[seat] = (sg_id, {code})
        elif sg_id == last:
            codes.add(code)
    return {c for _, codes in seats.values() for c in codes}


def sync_incumbent(cur) -> tuple[int, int]:
    """현직 표시를 incumbents() 에 맞춘다. (올린 수, 내린 수).

    register_members 는 올리기만 하고 내리지 않는다 (한 사람이 여러 선거에 걸쳐 있어서,
    한 선거만 보고 내리면 멀쩡한 현직이 내려간다). 그래서 새 선거가 들어오면 지난 임기
    단체장이 현직으로 남는다 — 2022년 구청장 55명이 2026년 당선자 227명과 함께 현직으로
    떠 있었다. 올리기도 여기서 한다. 재보궐 뒤에는 최근 선거만 다시 받아서, 잘못 내려간
    나머지 지역을 되살릴 데가 없다.

    국회의원은 건드리지 않는다. 열린국회정보 현역 API 가 사퇴·제명까지 반영해서 훨씬
    정확하고, 비례대표는 candidacy 에 아예 없어서 여기 기준으로는 전원 탈락한다.
    당선 기록이 하나도 없는 직위도 판단할 근거가 없으므로 그대로 둔다.
    """
    cur.execute("select sg_id from election where sg_typecode = %s", (TERM_CODE,))
    terms = {r[0] for r in cur.fetchall()}
    cur.execute(
        "select election_id, office, sd_name, district, member_code from candidacy"
        " where elected and member_code is not null and office <> '국회의원'"
    )
    wins = cur.fetchall()
    # 값이 바뀌는 사람만 쓴다 (Disk IO).
    cur.execute(
        "update member set is_incumbent = not is_incumbent"
        " where office = any(%s) and is_incumbent <> (code = any(%s))"
        " returning is_incumbent",
        (sorted({w[1] for w in wins}), sorted(incumbents(wins, terms))),
    )
    flags = [r[0] for r in cur.fetchall()]
    return sum(flags), len(flags) - sum(flags)


def register_members(cur, sg_id: str, code: str, current: bool = True) -> None:
    """당선인을 member 로 올리고 candidacy 에 연결한다.

    당선인 수집 단계에서 해야 한다. 공약 수집에 묻어두면 공약 API 가 없는 직위
    (시도의원 등)는 목록에 영영 안 뜬다.

    같은 이름·생년이 이미 있으면 그 코드를 쓴다. 국회의원이었다가 단체장이 된 사람은
    한 인물로 합쳐져 과거 발의 이력과 현재 공약이 같은 페이지에 모인다.

    current=False 는 지난 선거의 당선인이라 현직으로 올리면 안 된다는 뜻이다.
    이미 현직인 사람을 내리지는 않는다 (다른 선거에서 현직일 수 있다).
    내리는 일은 sync_incumbent 가 맡는다.

    낙선자도 member 로 올린다. 경쟁자 목록에서 이름을 눌러 그 사람 페이지로 갈 수
    있어야 하기 때문이다. 다만 **현직 표시는 당선자에게만** 붙인다. 여기서 elected
    를 안 보면 낙선자가 전부 현직이 된다 (실제로 2026 지방선거 후보가 들어오면서
    구시군의장 현직이 227명에서 584명으로 불어났었다).
    """
    cur.execute(
        "select huboid, name, birth, party, district, office, elected from candidacy"
        " where election_id = %s and sg_typecode = %s and huboid is not null",
        (sg_id, code),
    )
    elect_type = "비례대표" if code in PROPORTIONAL else "지역구"
    for huboid, name, birth, party, district, office, elected in cur.fetchall():
        cur.execute(
            "select code from member where name = %s and birth = %s limit 1", (name, birth)
        )
        hit = cur.fetchone()
        if not hit and district and district != "비례대표":
            # 생년이 소스마다 다른 사람이 있다. 열린국회정보와 선관위가 맹성규·정동영·
            # 정성호를 각각 다른 날로 준다 (음력/양력 차이로 보인다). 그러면 이름+생년이
            # 빗나가 한 사람이 두 행으로 갈리고, 의정활동과 선거공보가 서로 다른 행에
            # 붙어 양쪽 다 반쪽이 된다.
            #
            # 지역구까지 같은 동명이인은 사실상 없으므로 후보가 **정확히 한 명일 때만**
            # 같은 사람으로 본다. 여러 명이면 그냥 새 행을 만든다 — 남남을 한 사람으로
            # 합치는 쪽이 안 합치는 쪽보다 훨씬 나쁘다 ('남구' 구청장은 6명이다).
            #
            # 비례대표는 지역구 자리에 '비례대표' 라는 같은 글자가 들어가 누구나 서로
            # 맞아버린다. 실제로 이영애·이종성·최영희는 대수가 다른 동명이인이다.
            cur.execute(
                "select code from member where name = %s and office = %s"
                " and district like %s limit 2",
                (name, office, f"%{district}"),
            )
            rows = cur.fetchall()
            hit = rows[0] if len(rows) == 1 else None
        mcode = hit[0] if hit else f"nec-{huboid}"
        # 이미 있는 사람의 값은 덮지 않는다. 열린국회정보 쪽이 더 자세하다
        # (예: 지역구가 '서울 종로구' vs 선관위 '종로구'). 빈 칸만 채운다.
        cur.execute(
            "insert into member (code, name, birth, party, district, office,"
            " elect_type, is_incumbent) values (%s,%s,%s,%s,%s,%s,%s,%s)"
            " on conflict (code) do update set"
            "   party        = coalesce(member.party, excluded.party),"
            "   district     = coalesce(member.district, excluded.district),"
            "   elect_type   = coalesce(member.elect_type, excluded.elect_type),"
            "   is_incumbent = member.is_incumbent or excluded.is_incumbent"
            # 채울 빈 칸이 없으면 쓰지 않는다 (ingest.upsert 와 같은 이유: Disk IO).
            " where (member.party, member.district, member.elect_type, member.is_incumbent)"
            "   is distinct from (coalesce(member.party, excluded.party),"
            "   coalesce(member.district, excluded.district),"
            "   coalesce(member.elect_type, excluded.elect_type),"
            "   member.is_incumbent or excluded.is_incumbent)",
            (mcode, name, birth, party, district, office, elect_type,
             current and bool(elected)),
        )
        cur.execute(
            "update candidacy set member_code = %s where election_id = %s"
            " and sg_typecode = %s and huboid = %s",
            (mcode, sg_id, code, huboid),
        )


def birth_of(v):
    """생년월일을 YYYY-MM-DD 로 통일.

    선관위는 '19670502', 열린국회정보는 '1967-05-02' 로 준다. 형식이 다르면
    이름+생년 매칭이 전부 빗나가 같은 사람이 둘로 갈린다. 실제로 1,255명이 갈렸었다.
    """
    v = d(v)
    if not v:
        return None
    digits = "".join(ch for ch in v if ch.isdigit())
    if len(digits) == 8:
        return f"{digits[:4]}-{digits[4:6]}-{digits[6:8]}"
    return v


def num(v):
    v = d(v)
    if not v:
        return None
    try:
        return float(v.replace(",", "").replace("%", ""))
    except ValueError:
        return None


# --------------------------------------------------------------------------- 공약


def ingest_pledges(cur, office: str, latest_only: bool = True, refresh: bool = False) -> int:
    """선거공약 API. 공약서 제출 대상 직위만 제공한다(대통령/시도지사/구시군의장/교육감).

    공약서는 선거가 끝나면 바뀌지 않는다. 그래서 이미 공약이 들어온 당선인은 건너뛰고
    아직 없는 사람(새 선거의 당선인, 지난번에 못 받은 사람)만 부른다. refresh 면 전부 다시 받는다.
    """
    code = OFFICE_CODE[office]
    if code not in PLEDGE_TYPES:
        print(f"  {office}: 선거공약 API 대상이 아닙니다 (공약서 제출 의무 없음).",
              file=sys.stderr)
        return 0

    sg_ids = elections_for(cur, office)
    if latest_only:
        sg_ids = sg_ids[:1]

    total = 0
    for sg_id in sg_ids:
        cur.execute(
            "select huboid, member_code from candidacy"
            " where election_id = %s and sg_typecode = %s"
            " and huboid is not null and member_code is not null",
            (sg_id, code),
        )
        people = cur.fetchall()
        if not people:
            print(f"  {office} {sg_id}: 당선인이 없습니다. 먼저 `nec.py winners` 를 실행하세요.",
                  file=sys.stderr)
            continue
        if not refresh:
            cur.execute(
                "select distinct d.member_code from pledge_doc d join pledge p on p.doc_id = d.id"
                " where d.election_id = %s and d.kind = '공약서'", (sg_id,),
            )
            have = {r[0] for r in cur.fetchall()}
            skipped = sum(1 for _, m in people if m in have)
            people = [(h, m) for h, m in people if m not in have]
            if skipped:
                print(f"  {office} {sg_id}: 공약이 이미 있는 {skipped}명은 건너뜀", file=sys.stderr)
        for huboid, mcode in people:
            # 한 사람의 공약 호출이 끝내 실패해도 나머지는 받는다. 공약은 선거 뒤로 바뀌지
            # 않으므로 이번 회차에 못 받은 사람은 지난 회차의 공약이 그대로 남는다.
            # 실패는 FAILED 에 적어 두었다가 main() 끝에서 빨간불로 알린다.
            try:
                rows = fetch("pledge", sgId=sg_id, sgTypecode=code, cnddtId=huboid)
            except RuntimeError as e:
                FAILED.append(f"{office} {huboid}: {e}")
                print(f"  ! 건너뜀 {office} {huboid}: {e}", file=sys.stderr)
                continue
            if not rows:
                continue
            r = rows[0]
            cur.execute(
                "insert into pledge_doc (member_code, election_id, kind)"
                " values (%s,%s,'공약서')"
                " on conflict (member_code, election_id, kind) do nothing",
                (mcode, sg_id),
            )
            cur.execute(
                "select id from pledge_doc where member_code = %s and election_id = %s"
                " and kind = '공약서'", (mcode, sg_id),
            )
            row = cur.fetchone()
            if not row:
                continue
            doc_id = row[0]
            items = []
            for i in range(1, 11):
                title = d(r.get(f"prmsTitle{i}"))
                if not title:
                    continue
                # 본문 필드는 prmsCont 가 아니라 prmmCont 다 (선관위 API 의 오타). 실측 확인.
                items.append((doc_id, mcode, sg_id, i, title,
                              d(r.get(f"prmmCont{i}")) or d(r.get(f"prmsCont{i}")),
                              d(r.get(f"prmsRealmName{i}"))))
            # 내용이 같으면 손대지 않는다. 지우고 넣으면 id 가 바뀌어 판정·근거·검수가
            # cascade 로 사라지고 classify 부터 LLM 을 다시 돈다.
            cur.execute(
                "select doc_id, member_code, election_id, order_no, title, body, category"
                " from pledge where doc_id = %s order by order_no", (doc_id,),
            )
            if cur.fetchall() == items:
                total += len(items)
                continue
            cur.execute("delete from pledge where doc_id = %s", (doc_id,))
            if items:
                cur.executemany(
                    "insert into pledge (doc_id, member_code, election_id, order_no,"
                    " title, body, category, source)"
                    " values (%s,%s,%s,%s,%s,%s,%s,'공약서')",
                    items,
                )
            total += len(items)
        print(f"  {office} {sg_id}: 공약 {total}건", file=sys.stderr)
    return total



# --------------------------------------------------------------------------- run

OFFICES = ["시도지사", "교육감", "구시군의장"]  # 늘리려면 여기에 추가.
FAILED: list[str] = []  # 건너뛴 호출. 받은 것은 커밋하고, 하나라도 있으면 끝에 실패로 끝낸다.


def main():
    p = argparse.ArgumentParser()
    p.add_argument("step",
                   choices=["elections", "winners", "candidates", "ballots",
                            "pledges", "all"])
    p.add_argument("--office", default=None, help=f"기본값: {', '.join(OFFICES)}")
    p.add_argument("--refresh", action="store_true",
                   help="공약이 이미 있는 당선인도 다시 받는다 (기본은 없는 사람만)")
    p.add_argument("--all-elections", action="store_true",
                   help="역대 선거 전부 (기본은 최근 1회)")
    args = p.parse_args()

    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("DATABASE_URL 이 없습니다.")
    offices = [args.office] if args.office else OFFICES

    with psycopg.connect(dsn) as conn:
        if args.step in ("elections", "all"):
            with conn.cursor() as cur:
                n = ingest_elections(cur)
            conn.commit()
            print(f"[elections] {n}건", file=sys.stderr)

        if args.step in ("winners", "all"):
            for o in offices:
                with conn.cursor() as cur:
                    n = ingest_winners(cur, o, latest_only=not args.all_elections)
                conn.commit()
                print(f"[winners] {o} {n}명", file=sys.stderr)

        # 당선인 뒤에 돈다. 당선인 행이 먼저 있어야 덮어쓰기 걱정 없이 낙선자만 채워진다.
        if args.step in ("candidates", "all"):
            for o in offices:
                with conn.cursor() as cur:
                    n = ingest_candidates(cur, o, latest_only=not args.all_elections)
                conn.commit()
                print(f"[candidates] {o} {n}명", file=sys.stderr)

        # 후보 뒤에 돈다. 낙선자 행이 있어야 득표를 붙일 데가 있다.
        if args.step in ("ballots", "all"):
            for o in offices:
                with conn.cursor() as cur:
                    n = ingest_ballots(cur, o, latest_only=not args.all_elections)
                conn.commit()
                print(f"[ballots] {o} {n}건", file=sys.stderr)

        if args.step in ("pledges", "all"):
            for o in offices:
                with conn.cursor() as cur:
                    n = ingest_pledges(cur, o, refresh=args.refresh)
                conn.commit()
                print(f"[pledges] {o} {n}건", file=sys.stderr)

    if FAILED:
        print(f"[nec] 끝내 못 받은 호출 {len(FAILED)}건:", file=sys.stderr)
        for f in FAILED:
            print(f"  {f}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
