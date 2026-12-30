// 실행: node web/src/lib/summary.check.mjs  (Node 24 가 .ts 를 그대로 읽는다)
// 인물 쪽 요약 문장: 직위 이름·조사, 없는 값은 문장째 빠짐, 최근 판정 변화 묶기.
import assert from "node:assert";
import { headTitle, median, mpWins, summarize } from "./summary.ts";

assert.deepStrictEqual(["서울특별시", "충청남도", "세종특별자치시"].map((d) => headTitle("시도지사", d)), ["서울특별시장", "충청남도지사", "세종특별자치시장"]);
assert.deepStrictEqual(["기장군", "서구", "창원시"].map((d) => headTitle("구시군의장", d)), ["기장군수", "서구청장", "창원시장"]);
assert.equal(headTitle("교육감", "강원특별자치도"), "강원특별자치도교육감");
assert.deepStrictEqual(["초선", "재선", "5선", null].map(mpWins), [1, 2, 5, 0]);
assert.equal(median([3, 1, 2, 4]), 2.5);
assert.equal(median([]), null);

const P = (id, status, title = `공약${id}`) => ({ id, title, status, auto: true });
const peers = [{ present: 90, days: 100 }, { present: 94, days: 100 }, { present: 98, days: 100 }, { present: 1, days: 2 }];

const mp = summarize({
  name: "홍길동", office: "국회의원", district: "대전 서구갑", mpCount: "초선",
  term: { wins: 1, last_election: "20240410", last_vote_rate: 52.83 },
  others: [{ title: "대전 서구청장", wins: 2 }],
  pledges: { election_id: "20240410", bulletinOnly: true, changes: [], items: [P(1, "진행"), P(2, "미착수"), P(3, "판단불가")] },
  bills: { rep: 53, passed: 7, pending: 37 },
  attendance: { age: 22, present: 99, days: 100, as_of: "2026-08-26", peers },
  asset: { notice_date: "2026-03-26", net: "8.8억", first: false, peer: { label: "같은 공보에 실린 의원", n: 287, median: "17.8억" } },
});
assert.deepStrictEqual(mp, {
  heading: "홍길동 의원의 공개 기록 요약",
  paragraphs: [
    "홍길동 의원은 2024년 대전 서구갑에서 득표율 52.83%로 당선된 초선 국회의원입니다. 앞서 대전 서구청장에 두 차례 당선됐습니다.",
    "2024년 선거공보 공약 3건은 자동 판정으로 진행 1건, 미착수 1건, 판단불가 1건입니다. 진행으로 판정된 공약은 「공약1」입니다.",
    "제22대 국회에서 법안 53건을 대표발의했고 7건이 가결, 37건이 계류 중입니다. 본회의에는 회의일 100일 중 99일 출석했습니다(99.0%, 제22대 의원 중간값 94.0%, 2026년 8월 26일 기준). 2026년 3월 공개된 순재산은 8.8억 원이며, 같은 공보에 실린 의원 287명의 중간값은 17.8억 원입니다.",
  ],
  unknown: true,
});

const base = { name: "홍길동", office: "구시군의장", district: "기장군", sido: "부산", others: [],
  term: { wins: 1, last_election: "20260603", last_vote_rate: 45.03 } };
const ch = (pledge_id, prev_status, status, reason = "evidence") => ({ pledge_id, prev_status, status, reason });
const head = summarize({
  ...base, lost: { election_id: "20220601", vote_rate: 30.7 },
  pledges: { election_id: "20260603", bulletinOnly: false,
    items: [P(1, "진행"), P(2, "진행"), P(3, "판단불가"), P(4, "진행"), P(5, "판단불가")],
    changes: [
      ch(1, "판단불가", "진행"), ch(2, "판단불가", "진행"),
      ch(3, "판단불가", "진행"), ch(3, "진행", "판단불가", "llm"), // 갔다가 돌아온 것은 변화가 아니다
      ch(4, "진행", "진행"),                                      // 사유만 바뀐 줄
      ch(5, "진행", "판단불가", "rule"),                          // 기준 변경은 기록 변화가 아니다
    ] },
  asset: { notice_date: "2026-09-29", net: "1.3억", first: true },
});
assert.equal(head.heading, "홍길동 부산 기장군수의 공개 기록 요약");
assert.deepStrictEqual(head.paragraphs, [
  "홍길동 군수는 2026년 선거에서 득표율 45.03%로 처음 당선됐습니다. 2022년 같은 선거에도 출마했습니다(득표율 30.7%).",
  "2026년 공약 5건은 자동 판정으로 진행 3건, 판단불가 2건입니다. 최근 30일 사이 새 근거가 확인돼 「공약2」 등 2건이 판단불가에서 진행으로 바뀌었습니다.",
  "취임 후 첫 재산공개(2026년 9월)의 순재산은 1.3억 원입니다.",
]);
// 근거가 빠져 내려간 것은 '새 근거' 가 아니다
assert.match(summarize({ ...base, pledges: { election_id: "20260603", bulletinOnly: false, items: [P(1, "판단불가")],
  changes: [ch(1, "진행", "판단불가")] } }).paragraphs[1], /판정을 다시 확인해 「공약1」 1건이 진행에서 판단불가로/);

const oh = summarize({ ...base, office: "시도지사", district: "서울특별시", sido: undefined, mpCount: "초선",
  term: { wins: 5, last_election: "20260603", last_vote_rate: 49.22 } });
assert.equal(oh.paragraphs[0], "홍길동 시장은 2026년 선거에서 득표율 49.22%로 당선됐습니다. 서울특별시장에 다섯 차례, 국회의원에 한 차례 당선됐습니다.");
assert.match(summarize({ ...base, office: "시도지사", district: "경기도" }).paragraphs[0], /^홍길동 도지사는/);
assert.match(summarize({ ...base, term: { ...base.term, last_vote_rate: null } }).paragraphs[0], /무투표로 처음 당선/);

// 승계한 비례대표: 당선 기록·공약·표결이 없어도 빈 문장이나 0 이 나오지 않는다
assert.deepStrictEqual(summarize({ name: "홍길동", office: "국회의원", district: "", proportional: true, mpCount: "초선", others: [] }).paragraphs,
  ["홍길동 의원은 비례대표 초선 국회의원입니다."]);
// 임기 중에 들어온 의원은 중간값과 견주지 않는다
assert.match(summarize({ name: "홍길동", office: "국회의원", district: "", proportional: true, others: [],
  attendance: { age: 22, present: 2, days: 2, as_of: "2026-08-26", peers } }).paragraphs[1], /^제22대 국회 본회의에는 회의일 2일 중 2일 출석했습니다\(100\.0%, 2026년 8월 26일 기준\)\.$/);
console.log("ok");
