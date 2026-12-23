"""선관위 수집기 최소 검증. `python test_nec.py` 로 실행.

DATA_GO_KR_KEY 가 없어도 (a) 키 요구, (b) 엔드포인트 경로 유효성, (c) 코드표 정합성은 확인한다.
키가 있으면 실제 응답 형태까지 검증한다.
"""
import os

import httpx

import nec


def test_key_required():
    saved, nec.KEY = nec.KEY, None
    try:
        nec.fetch("sg_code")
        raise AssertionError("키 없이 호출이 통과되면 안 된다")
    except RuntimeError as e:
        assert "DATA_GO_KR_KEY" in str(e)
    finally:
        nec.KEY = saved


def test_endpoint_paths_exist():
    """공공데이터포털은 경로가 틀리면 NO_OPENAPI_SERVICE_ERROR 를 준다.
    가짜 키로 호출해 SERVICE_KEY_IS_NOT_REGISTERED_ERROR 가 나오면 경로는 맞는 것."""
    for op, url in nec.OPS.items():
        body = httpx.get(url, params={"serviceKey": "TEST", "resultType": "json"},
                         timeout=30).text
        assert "NO_OPENAPI_SERVICE_ERROR" not in body, f"{op}: 경로가 없다 — {url}"
        assert "SERVICE_KEY" in body or "RESULT" in body, f"{op}: 예상 밖 응답 — {body[:120]}"


def test_code_table():
    assert nec.OFFICE_CODE["시도지사"] == "3"
    assert nec.OFFICE_CODE["교육감"] == "11"
    assert nec.OFFICE_CODE["국회의원"] == "2"
    # 공약 API 는 선거공약서 제출 대상만 제공한다
    assert nec.PLEDGE_TYPES == {"1", "3", "4", "11"}
    assert all(o in nec.OFFICE_CODE for o in nec.OFFICES)


def test_birth_normalisation():
    """생년월일 형식이 어긋나면 인물이 둘로 갈린다. 실제로 1,255명이 갈렸었다."""
    assert nec.birth_of("19670502") == "1967-05-02"
    assert nec.birth_of("1967-05-02") == "1967-05-02"
    assert nec.birth_of("") is None and nec.birth_of(None) is None


def test_office_grouping():
    """비례대표는 별도 선거지만 당선되면 같은 직위다."""
    assert nec.office_of("7") == "국회의원"
    assert nec.office_of("2") == "국회의원"
    assert nec.office_of("8") == "시도의원"
    assert nec.office_of("3") == "시도지사"


TERMS = {"20220601", "20260603"}
# 실측 당선 기록을 줄인 것. 강원도는 2023년에 강원특별자치도가 됐다.
WINS = [
    ("20220601", "구시군의장", "강원도", "강릉시", "강릉-2022"),
    ("20220601", "구시군의장", "부산광역시", "남구", "부산남구-2022"),
    ("20260603", "구시군의장", "강원특별자치도", "강릉시", "강릉-2026"),
    ("20260603", "구시군의장", "부산광역시", "남구", "부산남구-2026"),
    ("20260603", "구시군의장", "울산광역시", "남구", "울산남구-2026"),
    ("20260603", "시도지사", "부산광역시", "부산광역시", "부산시장-2026"),
]
NOW_2026 = {"강릉-2026", "부산남구-2026", "울산남구-2026", "부산시장-2026"}


def test_future_election():
    """2027-04-07 재보궐이 목록에 먼저 올라와 구시군의장 현직 227명이 전부 내려갔었다."""
    ids = ["20220601", "20270407", "20260603"]
    assert nec.held(ids, "20261208") == ["20260603", "20220601"]
    assert nec.held(ids, "20270407")[0] == "20260603", "투표 당일은 아직 당선인이 없다"
    assert nec.held(ids, "20270408")[0] == "20270407"
    # 다음 전국 지방선거가 목록에만 있고 당선인이 없을 때도 지금 현직이 남는다
    assert nec.incumbents(WINS, TERMS | {"20300605"}) == NOW_2026


def test_partial_by_election():
    """재보궐은 치른 지역만 바뀐다. 이름이 같은 다른 시도의 '남구' 도 그대로다."""
    wins = WINS + [("20270407", "구시군의장", "부산광역시", "남구", "부산남구-2027")]
    assert nec.incumbents(wins, TERMS) == NOW_2026 - {"부산남구-2026"} | {"부산남구-2027"}


def test_new_term():
    """전국 지방선거면 전원 새 임기다. 이름이 바뀐 시도의 지난 당선자도 남지 않는다."""
    assert nec.incumbents(WINS, TERMS) == NOW_2026
    # 구시군의장 당선인만 먼저 들어온 상태. 시도지사는 아직 지난 임기가 현직이다.
    wins = WINS + [("20300605", "구시군의장", "부산광역시", "남구", "부산남구-2030")]
    assert nec.incumbents(wins, TERMS | {"20300605"}) == {"부산남구-2030", "부산시장-2026"}


def test_live():
    """키가 있을 때만. 선거 목록과 최신 시도지사 당선인을 실제로 받아본다."""
    els = nec.fetch("sg_code")
    assert len(els) >= 40, f"역대 선거가 {len(els)}건뿐"
    assert {"sgId", "sgTypecode", "sgName"} <= els[0].keys()

    gov = [e for e in els if e["sgTypecode"] == "3"]
    assert gov, "시도지사 선거가 목록에 없다"
    latest = nec.held([e["sgId"] for e in gov])[0]

    ws = nec.fetch("winner", sgId=latest, sgTypecode="3")
    assert len(ws) >= 15, f"시도지사 당선인이 {len(ws)}명 (17 예상)"
    assert {"huboid", "name", "jdName", "sdName", "dugyul"} <= ws[0].keys()

    p = nec.fetch("pledge", sgId=latest, sgTypecode="3", cnddtId=ws[0]["huboid"])
    if p:
        assert "prmsTitle1" in p[0], f"공약 제목 필드 없음: {list(p[0])[:8]}"
        # 본문은 prmsCont 가 아니라 prmmCont. 오타가 고쳐지면 여기서 걸린다.
        assert "prmmCont1" in p[0] or "prmsCont1" in p[0], "공약 본문 필드를 못 찾음"


if __name__ == "__main__":
    test_key_required()
    test_code_table()
    test_birth_normalisation()
    test_office_grouping()
    test_future_election()
    test_partial_by_election()
    test_new_term()
    test_endpoint_paths_exist()
    if not os.getenv("DATA_GO_KR_KEY"):
        raise SystemExit("경로·코드표 검증 통과. DATA_GO_KR_KEY 를 넣으면 실제 응답까지 검증합니다.")
    test_live()
    print("ok")
