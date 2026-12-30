/** 인물 쪽 맨 위 '공개 기록 요약' 문장. 화면에 이미 있는 값만 문장으로 옮긴다.
 *  - 평가하는 말(높다·많다)·이행률(%)·순위를 쓰지 않는다. 비교는 중간값을 나란히 적는 것까지다.
 *  - 없는 값은 문장째 뺀다. 0 이나 '없음' 으로 채우지 않는다.
 *  db.ts 를 import 하지 않는다 — summary.check.mjs 가 DB 설정 없이 돈다. 금액·지역은 표기한 글자로 받는다. */

const STATUSES = ["완료", "진행", "미착수", "판단불가"];
const COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
const times = (n: number) => `${COUNT[n] ?? n} 차례`;
const year = (id: string) => id.slice(0, 4);
/** '2026-03-26' → '2026년 3월' */
const ym = (d: string) => `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월`;
const ymd = (d: string) => `${ym(d)} ${Number(d.slice(8, 10))}일`;

/** '초선'·'재선'·'5선' → 1·2·5. 비례대표 당선은 선관위 기록에 없어 국회 선수는 이 글자로 센다. */
export const mpWins = (t?: string | null) =>
  !t ? 0 : t === "초선" ? 1 : t === "재선" ? 2 : Number(/^(\d+)선$/.exec(t)?.[1] ?? 0);

/** 직위 이름. '서울특별시'→'서울특별시장', '충청남도'→'충청남도지사', '기장군'→'기장군수', '서구'→'서구청장'. */
export function headTitle(office: string, district: string) {
  if (office === "교육감") return `${district}교육감`;
  const suffix = { 시: "장", 도: "지사", 군: "수", 구: "청장" }[district.slice(-1)];
  return suffix ? district + suffix : `${district} ${office}`;
}

export function median(v: number[]) {
  const a = [...v].sort((x, y) => x - y);
  const i = a.length >> 1;
  return !a.length ? null : a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
}

type Change = { pledge_id: number; status: string; prev_status: string | null; reason: string };

export type SummaryInput = {
  name: string;
  office: string;
  /** 국회의원은 '대전 서구갑'(비례는 빈 글자), 나머지는 '서울특별시'·'기장군'. */
  district: string;
  /** 시군구 앞에 붙일 시도 짧은 이름. '남구' 가 네 곳이다. */
  sido?: string;
  proportional?: boolean;
  /** 국회 선수 글자. 단체장·교육감이면 국회의원 이력이다. */
  mpCount?: string | null;
  term?: { wins: number; last_election: string | null; last_vote_rate: number | null };
  /** 지금 직위·국회의원이 아닌 다른 직위에 당선된 이력. title 은 '대전 서구청장'. */
  others: { title: string; wins: number }[];
  /** 처음 당선된 사람이 바로 앞서 같은 자리에 나와 떨어진 선거. */
  lost?: { election_id: string; vote_rate: number | null };
  pledges?: {
    election_id: string;
    bulletinOnly: boolean;
    items: { id: number; title: string; status: string | null; auto: boolean }[];
    /** 최근 30일 판정 이력. id 순. */
    changes: Change[];
  };
  bills?: { rep: number; passed: number; pending: number };
  attendance?: { age: number; present: number; days: number; as_of: string; peers: { present: number; days: number }[] };
  asset?: { notice_date: string; net: string; first: boolean; peer?: { label: string; n: number; median: string } };
};

const quote = (titles: string[], unit = "건") =>
  titles.length > 3
    ? `${titles.slice(0, 3).map((t) => `「${t}」`).join(", ")} 등 ${titles.length}${unit}`
    : titles.map((t) => `「${t}」`).join(", ");

function intro(i: SummaryInput, who: string, title: string) {
  const mp = i.office === "국회의원";
  const t = i.term;
  const elected = t?.last_election
    ? { y: `${year(t.last_election)}년`, how: t.last_vote_rate == null ? "무투표로" : `득표율 ${t.last_vote_rate}%로` }
    : null;
  const others = i.others.map((o) => `${o.title}에 ${times(o.wins)}`);
  if (mp) {
    const n = i.mpCount ? `${i.mpCount} 국회의원` : "국회의원";
    const head = i.proportional
      ? `${who}은 비례대표 ${n}입니다.`
      : elected && i.district
        ? `${who}은 ${elected.y} ${i.district}에서 ${elected.how} 당선된 ${n}입니다.`
        : `${who}은 ${i.district ? `${i.district} ` : ""}${n}입니다.`;
    return others.length ? `${head} 앞서 ${others.join(", ")} 당선됐습니다.` : head;
  }
  const josa = /[수사]$/.test(title) ? "는" : "은"; // 군수·도지사 / 시장·구청장·교육감
  if (!elected || !t) return `${who}${josa} 현직 ${title}입니다.`;
  const mpN = mpWins(i.mpCount);
  const past = [...others, ...(mpN ? [`국회의원에 ${times(mpN)}`] : [])];
  if (t.wins > 1) {
    return `${who}${josa} ${elected.y} 선거에서 ${elected.how} 당선됐습니다. ${[`${title}에 ${times(t.wins)}`, ...past].join(", ")} 당선됐습니다.`;
  }
  return [
    `${who}${josa} ${elected.y} 선거에서 ${elected.how} 처음 당선됐습니다.`,
    past.length && `앞서 ${past.join(", ")} 당선됐습니다.`,
    i.lost && `${year(i.lost.election_id)}년 같은 선거에도 출마했습니다${i.lost.vote_rate != null ? `(득표율 ${i.lost.vote_rate}%)` : ""}.`,
  ].filter(Boolean).join(" ");
}

/** 30일 사이 처음과 끝이 달라진 공약만, 가장 최근에 바뀐 것부터. 판정 기준이 바뀐 것은 기록 변화가 아니라 뺀다. */
function changed(items: { id: number; title: string; status: string | null }[], rows: Change[]) {
  const by = new Map<number, { from: string; last: Change; at: number }>();
  rows.forEach((r, at) => {
    if (r.prev_status == null || r.prev_status === r.status) return;
    by.set(r.pledge_id, { from: by.get(r.pledge_id)?.from ?? r.prev_status, last: r, at });
  });
  const groups = new Map<string, { titles: string[]; from: string; to: string; evidence: boolean }>();
  for (const [id, c] of [...by].sort((a, b) => b[1].at - a[1].at)) {
    const p = items.find((x) => x.id === id);
    const to = c.last.status;
    if (!p || p.status !== to || c.from === to || c.last.reason === "rule") continue;
    // 근거가 빠져 내려간 것까지 '새 근거가 확인돼' 라고 적지 않는다.
    const up = STATUSES.indexOf(to) < STATUSES.indexOf(c.from);
    const evidence = up && c.last.reason === "evidence";
    const key = `${c.from}|${to}|${evidence}`;
    const g = groups.get(key) ?? { titles: [], from: c.from, to, evidence };
    g.titles.push(p.title);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) =>
    `최근 30일 사이 ${g.evidence ? "새 근거가 확인돼" : "판정을 다시 확인해"} 「${g.titles[0]}」${
      g.titles.length > 1 ? ` 등 ${g.titles.length}건이` : " 1건이"} ${g.from}에서 ${g.to}${g.to === "완료" || g.to === "미착수" || g.to === "판단불가" ? "로" : "으로"} 바뀌었습니다.`);
}

function pledgeText(p: NonNullable<SummaryInput["pledges"]>) {
  const label = `${year(p.election_id)}년 ${p.bulletinOnly ? "선거공보 " : ""}공약 ${p.items.length}건`;
  const judged = p.items.filter((x) => x.status);
  if (!judged.length) return `${label}은 아직 이행 판정 전입니다.`;
  const n = (s: string | null) => p.items.filter((x) => x.status === s).length;
  const counts = [...STATUSES.filter((s) => n(s)).map((s) => `${s} ${n(s)}건`), n(null) && `판정 전 ${n(null)}건`].filter(Boolean);
  const out = [`${label}은 ${judged.every((x) => x.auto) ? "자동 판정으로" : "자동 판정과 사람 검수로"} ${counts.join(", ")}입니다.`];
  const moved = changed(p.items, p.changes);
  if (moved.length) out.push(...moved);
  else {
    const shown = ["완료", "진행"].filter((s) => n(s));
    for (const s of shown.length ? shown : n("미착수") ? ["미착수"] : []) {
      out.push(`${s}${s === "진행" ? "으로" : "로"} 판정된 공약은 ${quote(p.items.filter((x) => x.status === s).map((x) => x.title))}입니다.`);
    }
  }
  return out.join(" ");
}

function activityText(i: SummaryInput) {
  const out: string[] = [];
  const b = i.bills;
  if (b?.rep) {
    const st = [b.passed && `${b.passed}건이 가결`, b.pending && `${b.pending}건이 계류 중`].filter(Boolean);
    out.push(`제22대 국회에서 법안 ${b.rep}건을 대표발의했${
      !st.length ? "습니다" : `고 ${st.join(", ")}${b.pending ? "입니다" : "됐습니다"}`}.`);
  }
  const a = i.attendance;
  if (a?.days) {
    // 임기 중에 들어와 회의일수가 적은 사람은 중간값에도, 비교에도 넣지 않는다(출결 구획과 같은 기준).
    const full = Math.max(a.days, ...a.peers.map((p) => p.days));
    const m = a.days >= full / 2 ? median(a.peers.filter((p) => p.days >= full / 2).map((p) => p.present / p.days)) : null;
    const pc = (v: number) => `${(v * 100).toFixed(1)}%`;
    out.push(`${out.length ? "" : `제${a.age}대 국회 `}본회의에는 회의일 ${a.days}일 중 ${a.present}일 출석했습니다(${pc(a.present / a.days)}, ${
      m == null ? "" : `제${a.age}대 의원 중간값 ${pc(m)}, `}${ymd(a.as_of)} 기준).`);
  }
  return out;
}

function assetText(a: NonNullable<SummaryInput["asset"]>) {
  const head = a.first
    ? `취임 후 첫 재산공개(${ym(a.notice_date)})의 순재산은 ${a.net} 원`
    : `${ym(a.notice_date)} 공개된 순재산은 ${a.net} 원`;
  return a.peer ? `${head}이며, ${a.peer.label} ${a.peer.n}명의 중간값은 ${a.peer.median} 원입니다.` : `${head}입니다.`;
}

export function summarize(i: SummaryInput) {
  const mp = i.office === "국회의원";
  const title = mp ? "의원" : headTitle(i.office, i.district);
  const short = mp ? "의원" : /(시장|도지사|군수|구청장|교육감)$/.exec(title)?.[1] ?? i.office;
  const pledges = i.pledges?.items.length ? pledgeText(i.pledges) : null;
  return {
    heading: `${i.name} ${mp ? "의원" : `${i.sido ? `${i.sido} ` : ""}${title}`}의 공개 기록 요약`,
    paragraphs: [
      intro(i, `${i.name} ${short}`, title),
      pledges,
      [...activityText(i), i.asset && assetText(i.asset)].filter(Boolean).join(" "),
    ].filter((x): x is string => !!x),
    /** 판단불가가 하나라도 있으면 '미이행이 아님' 안내를 붙인다. */
    unknown: !!i.pledges?.items.some((x) => x.status === "판단불가"),
  };
}
