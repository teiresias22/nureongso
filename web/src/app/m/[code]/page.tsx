import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/lib/link";
import { photo } from "@/lib/photo";
import { notFound } from "next/navigation";
import {
  db, eok, districtArea, electionYear, hasBills, hasPledges, KIND_LABEL, lastPart, noteText,
  partyColor, partyLine, pct, shortDistrict, STATUS_BG, termText, wonK,
  type AssetReport, type Attendance, type Bill, type Candidacy, type Member, type MemberStats, type OfficeTerm,
  type BidNotice, type Cosponsor, type Ordinance, type PartyLine, type PledgeOverlap, type Rival, type RivalPledge, type Research, type Sidejob, type Study, type Trip,
} from "@/lib/db";
import { INDEX_ROBOTS, kstYear, ldJson, pageOg, SITE } from "@/lib/site";
import { headTitle, summarize } from "@/lib/summary";
import { changeMarks, daysAgo, pledgeHasDetail, reviewCount } from "@/lib/timeline";
import { CompareButton, ShareButton } from "./actions";
import { Columns, StackBar, Strip, type Part } from "./charts";
import { TocNav } from "./toc";

const PAGE = 50;
const DISTRICT_BID_PAGE = 30;

/** 후보 간 공약 비교를 화면에 내보낼지. 아래 섹션의 주석 참고.
 *  2026-09-30 공약서 재적재로 쌍이 지워져 다시 만들었다. flash-lite 는 표본 21/30 이라 버리고,
 *  gemma-4-31b(24/30, 애매한 것 포함 27/30)로 켰고, 2026-10-28 까지 gemini-3.5-flash 가 254곳을
 *  다 덮어썼다(임시 race.yml, 지움). 그 482쌍 표본 30: 사람 확인으로 맞음 28 · 일부만 2 · 틀림 0
 *  (Claude 30/30 · Codex 19/30 맞음이라 본 것 — Codex 는 범위 차이까지 틀림으로 봤다). */
const SHOW_RACE = true;

/** 제22대 국회 임기 시작. 이 날 전 공고는 21대 임기의 것이다. */
const MP_TERM_START = "2024-05-30";
/** 제22대 국회 임기 시작(2024-05-30) + 1년. 이 날 전에 나온 공고는 전임 임기에
 *  준비된 것일 수 있다 — 공공 공사는 예산 편성부터 발주까지 보통 1년이 넘는다.
 *  버리지 않고 표시만 한다. 판단은 보는 사람 몫이다. */
const MP_TERM_EARLY_UNTIL = "2025-05-30";

/** 제9회 지방선거 당선자 취임일. 단체장·교육감은 이 날부터가 자기 임기다. */
const HEAD_TERM_START = "2026-07-01";
/** 취임(2026-07-01) + 1년. 의원과 같은 기준이다 — 임기 시작 1년 안의 공고는
 *  전임 임기에 준비된 것일 수 있다. 취임 석 달째인 지금은 전부가 여기 걸리는데,
 *  그게 사실이라 그대로 붙인다. 시간이 지나면 저절로 갈린다. */
const HEAD_TERM_EARLY_UNTIL = "2027-07-01";

/** 단체장·교육감이 장으로 있는 발주기관 이름. collector/judge.py 의 ordin_org 와
 *  같은 규칙이다 — 조례를 찾을 때 쓰는 기관명이 발주기관명과 같은 형식이다.
 *  시군구는 시도까지 있어야 한다 ('남구' 가 네 곳). 교육감은 지자체가 아니라 교육청이다. */
const SIDO_ALIAS: Record<string, string> = {
  광주광역시: "전남광주통합특별시",
  전라남도: "전남광주통합특별시",
};
const headOrgOf = (office: string | null, sd: string | null, district: string | null) => {
  if (!sd) return null;
  const sido = SIDO_ALIAS[sd] ?? sd;
  if (office === "구시군의장") return district ? `${sido} ${district}` : null;
  if (office === "교육감") return `${sido}교육청`;
  return sido;
};

type DistrictBid = {
  id: string;
  name: string;
  org: string | null;
  budget: number | null;
  notice_at: string | null;
  region: string | null;
  url: string | null;
};

/** 처리 상태 필터. proc_result 는 '원안가결/수정가결/폐기/대안반영폐기...' 처럼
 *  값이 여러 가지라 접두 매칭이 아니라 의미 단위로 묶는다. */
const BILL_FILTERS = [
  { key: "", label: "전체", tone: "" },
  { key: "passed", label: "가결", tone: "passed" },
  { key: "pending", label: "계류", tone: "pending" },
  { key: "dropped", label: "폐기·기타", tone: "dropped" },
] as const;

/** 처리 상태 색. 공약 판정 배지(StatusBadge)와 같은 뜻의 색을 쓴다 —
 *  된 것은 초록, 진행 중은 주황, 끝났지만 안 된 것은 회색. 한 화면에 둘이
 *  같이 있으므로 색이 어긋나면 읽는 사람이 다시 배워야 한다. */
const BILL_TONE: Record<string, string> = {
  passed: "border-green-600/40 bg-green-600/10 text-green-700 dark:text-green-400",
  pending: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  dropped: "border-line bg-foreground/5 text-muted",
};

/** 국회 기록 그대로 가른다. '대안반영폐기' 는 여기서 폐기로 둔다 — 공식 기록이
 *  그렇다. 그 내용이 대안으로 통과했는지는 공약 판정에서 따로 확인하고, 그쪽
 *  배지에 '대안에 반영돼 통과' 로 적는다 (judge.py law_merged). */
const billTone = (r?: string | null) =>
  !r ? "pending" : r.includes("가결") ? "passed" : "dropped";

/** 공약 출처가 둘이라 섞으면 안 된다. 대표공약은 법정 상한이 있는 5~10건이고,
 *  선거공보는 후보가 낸 전체 공약이다. */
const PLEDGE_SOURCES = [
  {
    key: "공약서",
    title: "대표공약 (선거공약서)",
    note: "후보가 선거관리위원회에 제출한 선거공약서의 대표 공약입니다. 공직선거법상 게재 수가 제한돼 지방선거는 5개, 대통령선거는 10개까지만 실립니다.",
  },
  {
    key: "선거공보",
    title: "공약 (선거공보)",
    note: "후보가 유권자에게 배포한 선거공보에서 뽑은 공약입니다. AI 가 PDF 원문을 읽어 정리했습니다.",
  },
] as const;

/** 발의 연도 칩에 쓸 해. 지금 DB 에 든 법안은 제22대 것뿐이라(실측: 가장 이른
 *  발의일이 2024-05-30) 개원 연도부터 올해까지면 빠짐없이 덮는다.
 *  ponytail: 상수 하나로 끝낸다. 지난 대수 법안을 수집하게 되면 이 범위로는 모자라니
 *  그때 의원별 최초 발의 연도를 질의해 채운다. */
const BILL_YEAR_FROM = 2024;
/** 이 페이지가 쓰는 member 칸. 연락처·생년 같은 건 안 쓴다(Member 타입과 같다). */
const MEMBER_COLS = "code, name, office, party, district, elect_type, term_count, terms, committees, photo_url";
/** 국회 공개 명단의 보좌진 칸 순서(ingest.py STAFF_ROLES 와 같다). */
const STAFF_ROLES = ["보좌관", "비서관", "비서"] as const;
/** 업무추진비 목록에 펼칠 최근 줄 수. 한 달에 40~50건이라 한두 달치다. */
const EXPENSE_SHOW = 60;
const billYears = () => {
  const now = kstYear();
  return Array.from({ length: now - BILL_YEAR_FROM + 1 }, (_, i) => String(now - i));
};

/** 의원의 법안 목록. 건수는 member_stats 에서 따로 읽는다 — PostgREST 가 1000행에서 잘라서
 *  여기 길이를 세면 1000건 넘는 의원의 통계가 조용히 틀어진다. */
function bills(code: string, role: "rep" | "co", filter: string, year: string, page: number) {
  let q = db
    .from("member_bill")
    .select("bill_id,bill_no,name,committee,proposed_at,proc_result,proposer,detail_link",
            { count: "exact" })
    .eq("member_code", code)
    .eq("role", role);
  if (filter === "passed") q = q.like("proc_result", "%가결%");
  else if (filter === "pending") q = q.is("proc_result", null);
  else if (filter === "dropped") q = q.not("proc_result", "is", null).not("proc_result", "like", "%가결%");
  // 연도는 처리 상태와 따로 걸린다 — '2025년에 낸 것 중 가결된 것' 을 볼 수 있어야 한다.
  if (year) q = q.gte("proposed_at", `${year}-01-01`).lte("proposed_at", `${year}-12-31`);
  return q
    .order("proposed_at", { ascending: false, nullsFirst: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
}

type SP = {
  rep?: string; co?: string; repPage?: string; coPage?: string;
  repYear?: string; coYear?: string;
  bidYear?: string; bidPage?: string;
};

/** 이 서비스는 팜플랫에서 이름을 보고 검색해 들어오는 것으로 시작한다.
 *  558명이 레이아웃의 기본 제목 하나를 공유하면 그 경로가 막힌다. */
export async function generateMetadata(
  { params }: { params: Promise<{ code: string }> },
): Promise<Metadata> {
  const { code } = await params;
  const [{ data: member }, { data: stats }, { data: rec }] = await Promise.all([
    // 본문과 같은 select 라 하루 데이터 캐시를 한 칸으로 같이 쓴다.
    db.from("member").select(MEMBER_COLS).eq("code", code).maybeSingle(),
    db.from("member_stats").select("*").eq("code", code).maybeSingle(),
    // 현직만 있다(member_record). 역대 인물은 비어 있어 수치를 빼고 쓴다.
    db.from("member_record").select("present, days, net_k").eq("code", code).maybeSingle(),
  ]);
  if (!member) return { title: "찾을 수 없는 사람" };

  const m = member as Pick<Member, "name" | "office" | "party" | "district">;
  const s = (stats ?? undefined) as MemberStats | undefined;
  const tags = [lastPart(m.party), shortDistrict(m.district)].filter(Boolean).join("·");
  const who = `${m.name} ${m.office ?? "국회의원"}${tags ? `(${tags})` : ""}`;

  // 검색 결과에서 클릭을 만드는 건 홍보 문구가 아니라 수치다.
  const facts: string[] = [];
  if (hasBills(s)) {
    facts.push(`대표발의 ${s!.rep_count}건(가결 ${s!.rep_passed})`, `공동발의 ${s!.co_count}건`);
  }
  if (hasPledges(s)) facts.push(`공약 ${s!.pledge_count}건`);
  const r = rec as { present: number | null; days: number | null; net_k: number | null } | null;
  if (r?.days) facts.push(`본회의 출석 ${pct(r.present ?? 0, r.days)}%`);
  if (r?.net_k != null) facts.push(`순재산 ${eok(r.net_k)}`);

  // 제목 뒤에는 사람들이 이름 옆에 붙여 치는 말('홍길동 재산', '홍길동 출석률')을 이 쪽에 실제로 있는 것만 단다.
  // 이름과 직위만이면 그 검색어가 설명에만 있어 제목으로 맞지 않았다.
  const topics = [
    hasPledges(s) && "공약",
    hasBills(s) && "발의",
    r?.days && "출석률",
    r?.net_k != null && "재산",
  ].filter(Boolean);
  const title = `${who} ${topics.length ? topics.join("·") : "공약·활동"} 기록`;
  const description = facts.length
    ? `${who}. ${facts.join(" · ")}. 공약·의정활동·재산 등 공개 기록을 원문 출처와 함께 봅니다.`
    : `${who}. 공약과 활동 기록을 원문 출처와 함께 봅니다.`;

  return {
    title,
    description,
    // 법안 목록 필터·페이지가 쿼리로 붙는다. canonical 이 없으면
    // ?rep=passed&repPage=3 같은 조합이 전부 따로 색인된다.
    alternates: { canonical: `/m/${code}` },
    // 의원 쪽은 색인 유지 대상이다(루트 layout 기본값 noindex 를 덮는다, lib/site.ts).
    robots: INDEX_ROBOTS,
    // 이미지는 이 경로의 opengraph-image(의원 카드)가 채운다.
    ...pageOg(title, description, `/m/${code}`, { type: "profile", image: false }),
  };
}

export default async function MemberPage({
  params, searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<SP>;
}) {
  const { code } = await params;
  const sp = await searchParams;
  const repFilter = sp.rep ?? "";
  const coFilter = sp.co ?? "";
  // 주소로 아무 값이나 들어올 수 있다. 목록에 없는 해는 필터 없음으로 떨어뜨린다.
  const years = billYears();
  const repYear = years.includes(sp.repYear ?? "") ? sp.repYear! : "";
  const coYear = years.includes(sp.coYear ?? "") ? sp.coYear! : "";
  const repPage = Math.max(1, Number(sp.repPage) || 1);
  const coPage = Math.max(1, Number(sp.coPage) || 1);

  const [
    { data: member, error: memberError },
    { data: stats },
    { data: repBills, count: repTotal },
    { data: coBills, count: coTotal },
    { data: candidacies },
    { data: terms },
    { data: docLinks },
    { data: pledges },
    { data: assetRows },
    { data: lineRow },
    { data: attRows },
    { data: sidejobRows },
    { data: tripRows },
    { data: researchRows },
    { data: studyRows },
    { data: staffRows },
    { data: cosignRows },
  ] = await Promise.all([
    db.from("member").select(MEMBER_COLS).eq("code", code).maybeSingle(),
    db.from("member_stats").select("*").eq("code", code).maybeSingle(),
    bills(code, "rep", repFilter, repYear, repPage),
    bills(code, "co", coFilter, coYear, coPage),
    db.from("candidacy")
      .select("id, election_id, sg_typecode, office, sd_name, district, party, giho, vote_rate, elected, member_code")
      .eq("member_code", code).order("election_id", { ascending: false }),
    db.from("member_office_term").select("*").eq("member_code", code),
    // 선거공보 원문 PDF. 공약은 이 PDF 를 AI 가 읽어 정리한 것이라, 정리가 미덥지
    // 않으면 원문으로 갈 수 있어야 한다. 사람당 많아야 서너 줄이다.
    db.from("pledge_doc_link").select("election_id, kind, pdf_url").eq("member_code", code),
    db
      .from("pledge")
      .select(
        "id, title, body, category, election_id, source, kinds, pledge_status(status, decided_by, note), pledge_evidence(kind, ref_id, summary, review)",
      )
      .eq("member_code", code)
      .order("order_no"),
    // 재산공개 — 국회의원은 국회공보, 단체장·교육감은 관보. 한 사람에 해마다 한 줄이라
    // 많아야 열 줄 남짓이다(국회의원이었다가 단체장이 된 사람은 둘이 이어진다).
    db.from("asset_report")
      .select("pdf_id, source, position, peer, kind, notice_date, issue, page, source_url, total_prev_k, total_now_k, breakdown, refused")
      .eq("member_code", code)
      .order("notice_date", { ascending: false, nullsFirst: false }),
    db.from("member_party_line").select("*").eq("code", code).maybeSingle(),
    // 출결은 대수마다 한 줄(21대·22대). 최근 대수가 위.
    db.from("attendance")
      .select("age, session_no, as_of, days, present, absent, leave, trip, absence_report, source_url")
      .eq("member_code", code)
      .order("age", { ascending: false }),
    db.from("member_sidejob")
      .select("id, age, opened_at, org, position, decision, decision_kind")
      .eq("member_code", code)
      .order("opened_at", { ascending: false, nullsFirst: false }),
    db.from("member_trip")
      .select("id, age, companions, destination, purpose, period, start_on, end_on, funder, reported")
      .eq("member_code", code)
      .order("start_on", { ascending: false, nullsFirst: false }),
    db.from("member_research")
      .select("id, age, group_name, topic, objective, role, member_cnt, link_url")
      .eq("member_code", code)
      .order("age", { ascending: false })
      .order("group_name"),
    db.from("member_study")
      .select("id, age, year, quarter, title, kind, requesters")
      .eq("member_code", code)
      .order("year", { ascending: false, nullsFirst: false })
      .order("quarter", { ascending: false, nullsFirst: false }),
    // 지금 있는 보좌진. ingest.py staff 가 매일 국회 명단과 맞춰 둔다.
    db.from("member_staff").select("role").eq("member_code", code).is("left_on", null),
    // 이 사람이 대표발의한 법안에 가장 자주 이름을 올린 현직 의원 5명(cosponsor_top). 3건 미만은
    // 동률 속에서 의원 코드 순으로 뽑힌 것이라 뺀다(관계도 /network 와 같은 기준).
    db.from("cosponsor_top").select("b, n, nrep, b_name, b_party").eq("a", code).gte("n", 3).order("rk"),
  ]);

  // DB 가 멈췄을 때 '없는 사람' 404 를 내면 검색엔진이 실제 인물 페이지를 지운다.
  // 던져서 500 으로 낸다 — 일시 오류로 보고 다시 온다.
  if (memberError) throw memberError;
  if (!member) notFound();
  const m = member as Member;

  // 같은 선거·같은 지역구에 나온 다른 후보들. '누구와 붙어서 이겼나' 가 득표율만큼 중요하다.
  // election_id 와 district 를 각각 in 으로 좁힌 뒤 짝이 맞는 것만 남긴다. 둘을 짝지어
  // 거르는 or(and(...)) 필터는 지역구 이름에 따옴표·괄호가 섞이면 깨진다.
  const runs = (candidacies ?? []) as Candidacy[];
  const rivalQ = runs.length
    ? db
        .from("candidacy")
        .select("id, election_id, sg_typecode, sd_name, district, name, party, giho, vote_rate, elected, member_code")
        .in("election_id", [...new Set(runs.map((c) => c.election_id))])
        .in("district", [...new Set(runs.map((c) => c.district).filter(Boolean))] as string[])
    : Promise.resolve({ data: [] });
  // 네 가지를 다 맞춰야 한 선거구가 된다.
  // - sg_typecode: 지방선거는 시도지사·교육감·교육의원이 같은 날 같은 '강원도' 에서
  //   치러져서, 선거일과 지역만 맞추면 교육감 후보가 도지사 경쟁자로 섞인다.
  // - sd_name: '남구' 는 광주·대구·부산·울산에 다 있다. 시도를 안 보면 광주 남구청장
  //   김병내(무투표당선)에게 전국의 남구 후보 8명이 경쟁자로 붙었다. 동구·서구·중구·
  //   북구도 같고, 국회의원까지 합쳐 현직 57명이 이 상태였다.
  const rivalsOf = (c: Candidacy) =>
    ((rivalRows ?? []) as Rival[])
      .filter((r) => r.election_id === c.election_id && r.sg_typecode === c.sg_typecode
                     && r.sd_name === c.sd_name && r.district === c.district && r.id !== c.id)
      .sort((a, b) => Number(b.elected) - Number(a.elected) || (a.giho ?? "").localeCompare(b.giho ?? ""));
  // 근거로 붙은 조례의 이름과 원문 주소. 법안은 우리 안에 /bill/[id] 페이지가 있지만
  // 조례는 없으므로 국가법령정보센터 원문으로 직접 보낸다.
  const ordinIds = [
    ...new Set(
      (pledges ?? []).flatMap((p) =>
        ((p.pledge_evidence ?? []) as unknown as { kind: string; ref_id: string }[])
          .filter((e) => e.kind === "ordin")
          .map((e) => e.ref_id),
      ),
    ),
  ];
  const ordinQ = ordinIds.length
    ? db.from("ordinance").select("id, name, rr_kind, effective_at, url").in("id", ordinIds)
    : Promise.resolve({ data: [] });
  const bidIds = [
    ...new Set(
      (pledges ?? []).flatMap((p) =>
        ((p.pledge_evidence ?? []) as unknown as { kind: string; ref_id: string }[])
          .filter((e) => e.kind === "bid")
          .map((e) => e.ref_id),
      ),
    ),
  ];
  const bidQ = bidIds.length
    ? db.from("bid_notice").select("id, name, budget, notice_at, url").in("id", bidIds)
    : Promise.resolve({ data: [] });

  // 선거·출처마다 공보 PDF 가 하나씩이다. 공약마다 같은 주소를 붙이면 한 사람에게
  // 수십 번 반복되므로 구획 머리글에 한 번만 건다.
  const pdfBy = new Map(
    (docLinks ?? []).map((d) => [`${d.election_id}|${d.kind}`, d.pdf_url as string]),
  );

  const s: MemberStats = stats ?? {
    code,
    rep_count: 0, co_count: 0, rep_passed: 0, rep_pending: 0,
    vote_total: 0, vote_yes: 0, vote_no: 0, vote_blank: 0, vote_absent: 0,
    pledge_count: 0, pledge_done: 0, pledge_judged: 0,
    pledge_law: 0, pledge_law_filed: 0, pledge_law_passed: 0,
  };
  const attended = s.vote_total - s.vote_absent;
  const showBills = hasBills(s);
  // terms·term_count·committees·elect_type 는 국회 전용 필드다. 국회의원 출신
  // 단체장에게 그대로 보이면 지금 그 직위의 정보로 오해된다.
  const isMP = (m.office ?? "국회의원") === "국회의원";
  // 지역구에서 임기 중 발주된 공공 공사. 공약과는 잇지 않는다 — 한 시군구를 여럿이
  // 나눠 갖는 의원이 253명 중 168명이라 누구 덕인지 가릴 수가 없다. 사실만 보인다.
  const isDistrictMP = isMP && m.elect_type !== "비례대표";
  // 이번 직위로 당선된 선거. 발주 기관(headOrg)과 아래 공약 비교가 여기서 갈린다.
  const ownRace = isMP ? undefined : runs.find((c) => c.elected && c.office === m.office);

  // 발주 공사. 두 갈래인데 뜻이 다르다.
  //   국회의원 — 지역구 안에서 남이 발주한 것. 본인은 발주 권한이 없다.
  //   단체장·교육감 — 본인이 장으로 있는 기관이 발주한 것.
  // 뒤쪽이 훨씬 가깝지만 그래도 '해냈다' 는 아니다 (전임자가 준비한 사업이 많다).
  const headOrg = isMP ? null : headOrgOf(m.office, ownRace?.sd_name ?? null, ownRace?.district ?? null);
  const showBids = isDistrictMP || !!headOrg;
  // 국회의원은 22대 개원부터, 단체장·교육감은 2026년 취임부터. 남의 임기에 나온
  // 공고를 자기 것처럼 늘어놓으면 안 된다. 연도를 골라도 이 바닥은 지킨다.
  const bidFrom = isMP ? MP_TERM_START : HEAD_TERM_START;
  const bidYears = years.filter((y) => y >= bidFrom.slice(0, 4));
  const bidYear = bidYears.includes(sp.bidYear ?? "") ? sp.bidYear! : "";
  const bidPage = Math.max(1, Number(sp.bidPage) || 1);
  const districtBidQ = showBids
    ? (() => {
        let q = isDistrictMP
          ? db.from("member_district_bid")
              .select("id, name, org, budget, notice_at, region, url", { count: "exact" })
              .eq("member_code", code)
          : db.from("bid_notice_uniq")
              .select("id, name, org, budget, notice_at, region, url", { count: "exact" })
              .eq("org", headOrg!);
        q = q.gte("notice_at", bidYear && `${bidYear}-01-01` > bidFrom ? `${bidYear}-01-01` : bidFrom);
        if (bidYear) q = q.lte("notice_at", `${bidYear}-12-31`);
        return q
          .order("budget", { ascending: false, nullsFirst: false })
          .range((bidPage - 1) * DISTRICT_BID_PAGE, bidPage * DISTRICT_BID_PAGE - 1);
      })()
    : Promise.resolve({ data: [], count: 0 });

  // 업무추진비. 시도지사·교육감만 모은다(collector/expense.py). 취임 전 줄은 전임자 돈이라
  // 기관이 같아도 빼고 센다. 기관 이름('○○교육청')은 headOrg 와 같게 저장한다.
  const expenseOrg = m.office === "시도지사" || m.office === "교육감" ? headOrg : null;
  const expenseQ = expenseOrg
    ? Promise.all([
        db.from("head_expense_month").select("month, n, total")
          .eq("org", expenseOrg).gte("month", HEAD_TERM_START).order("month"),
        db.from("head_expense")
          .select("source_url, seq, period, used_at, place, purpose, amount, headcount")
          .eq("org", expenseOrg).gte("used_at", HEAD_TERM_START)
          .order("used_at", { ascending: false, nullsFirst: false }).limit(EXPENSE_SHOW),
      ])
    : Promise.resolve([{ data: [] }, { data: [] }]);

  // 국회의원은 열린국회정보의 선수를, 나머지는 선관위 당선 횟수를 쓴다.
  const term = ((terms ?? []) as OfficeTerm[]).find((t) => t.office === m.office);
  const showPledges = hasPledges(s);
  // 공약이 실제로 있는 선거만, 최근 순. 첫 번째가 이번 임기다.
  const pledgeElections = [...new Set((pledges ?? []).map((p) => p.election_id as string))]
    .filter(Boolean)
    .sort()
    .reverse();
  // 인물 카드의 이번 임기 판정 건수. 비율(완료 X/Y %)은 판단불가가 많아 '0% 이행' 으로 읽혔다(판정 계획 결정 O).
  const nowStatus = new Map<string, number>();
  for (const p of pledges ?? []) {
    const st = (p.pledge_status as unknown as { status: string } | null)?.status;
    if (st && p.election_id === pledgeElections[0]) nowStatus.set(st, (nowStatus.get(st) ?? 0) + 1);
  }

  // 목차. 사람마다 있는 구획이 달라(N선 의원은 지난 임기 공약이 여럿, 단체장은
  // 법안 목록이 없다) 화면을 그리는 조건과 같은 기준으로 여기서 한 번 만든다.
  // 둘이 어긋나면 눌러도 안 움직이는 줄이 생긴다.
  const assets = (assetRows ?? []) as AssetReport[];
  const atts = (attRows ?? []) as Attendance[];
  const att = atts[0];
  const line = lineRow as PartyLine | null;
  // 비교 띠에 쓸 다른 의원들. 출결은 그 대수 전원(21대 322·22대 299 — 1000행 상한 아래),
  // 정당 표는 비교가 100표 이상인 사람만(재보궐로 막 들어온 몇 표짜리가 끝에 몰린다).
  // 경쟁 후보·근거 조례·발주 공고·발주 공사·업무추진비도 여기서 같이 기다린다. 모두 첫 묶음
  // 결과만 있으면 되고 서로는 기다릴 필요가 없다. 따로 기다리면 왕복이 하나 더 는다.
  const [
    { data: rivalRows }, { data: ordinRows }, { data: bidRows },
    { data: attPeers }, { data: linePeers }, { data: issueStats },
    { data: districtBids, count: districtBidTotal }, [{ data: expenseMonths }, { data: expenseRows }],
    { data: changedRows }, { data: everChanged },
  ] = await Promise.all([
    rivalQ, ordinQ, bidQ,
    att
      ? db.from("attendance").select("age, present, days").eq("age", att.age)
      : Promise.resolve({ data: [] }),
    line?.party_counted
      ? db.from("member_party_line").select("party_counted, against_party").gte("party_counted", 100)
      : Promise.resolve({ data: [] }),
    // 재산 비교 눈금: 비교 집단(같은 공보의 의원 / 그해 정기공개의 같은 직위)의 평균·중간값.
    // asset_issue_stats 가 SQL 에서 센다.
    assets.some((a) => a.peer)
      ? db.from("asset_issue_stats").select("peer, n, mean_k, median_k")
          .in("peer", assets.flatMap((a) => (a.peer ? [a.peer] : [])))
      : Promise.resolve({ data: [] }),
    districtBidQ,
    expenseQ,
    // 최근 30일 안에 판정이 바뀐 공약(판정 이력). 표가 아직 없는 DB 면 오류 → 비어 있을 뿐이다.
    pledges?.length
      ? db.from("pledge_status_log").select("pledge_id, at, status, prev_status, reason, pledge!inner(member_code)")
          .eq("pledge.member_code", code).not("prev_status", "is", null)
          .gte("at", daysAgo(30)).order("id")
      : Promise.resolve({ data: [] }),
    // 판정이 한 번이라도 바뀐 공약. 상세 링크를 달지 정한다(pledgeHasDetail). 사람당 많아야 수십 줄(실측 최대 32).
    pledges?.length
      ? db.from("pledge_status_log").select("pledge_id, pledge!inner(member_code)")
          .eq("pledge.member_code", code).not("prev_status", "is", null)
      : Promise.resolve({ data: [] }),
  ]);
  // 공약마다 가장 최근에 상태가 바뀐 날(한국 날짜 MM.DD). 규칙 변경만 있으면 '기준 변경' 으로 따로 적는다.
  const changedOn = changeMarks((changedRows ?? []) as Parameters<typeof changeMarks>[0]);
  const changedIds = new Set((everChanged ?? []).map((r) => (r as { pledge_id: number }).pledge_id));
  const ordinBy = new Map(
    (ordinRows ?? []).map((o) => [o.id as string, o as Ordinance]),
  );
  const bidBy = new Map((bidRows ?? []).map((b) => [b.id as string, b as BidNotice]));

  // 같은 선거구에 함께 나온 후보들의 공약 중 같은 약속. 한 지역 공약은 비슷비슷해서,
  // 무엇이 같은지 갈라 줘야 무엇이 다른지 보인다.
  //
  // 공약서(대표공약)끼리만 본다. 당선인은 선거공보 전체 공약도 있지만 낙선자는 공약서
  // 5~10개뿐이라 섞으면 한쪽만 길어 비교가 기울어진다.
  //
  // 국회의원은 대상이 아니다. 선관위가 선거 후 당선인 공약만 남겨 낙선자 것을 구할 수 없다.
  const raceRivals = ownRace ? rivalsOf(ownRace) : [];
  const myDocPledges = (pledges ?? []).filter(
    (p) => p.source === "공약서" && p.election_id === ownRace?.election_id,
  );
  const rivalCodes = [...new Set(raceRivals.map((r) => r.member_code).filter(Boolean))] as string[];
  // 쌍은 a<b 로 한 줄만 있다. 내 공약이 a 쪽일 수도 b 쪽일 수도 있어 양쪽을 다 찾는다.
  // 경쟁자 공약과 같이 받는다 — 다른 선거에서 온 쌍은 아래에서 rivalById 로 걸러진다.
  const myIds = myDocPledges.map((p) => p.id as number);
  const [{ data: rivalPledges }, { data: overlapRows }] = rivalCodes.length && myIds.length
    ? await Promise.all([
      db
        .from("pledge")
        .select("id, member_code, title")
        .in("member_code", rivalCodes)
        .eq("election_id", ownRace!.election_id)
        .eq("source", "공약서")
        .order("order_no"),
      db
        .from("pledge_overlap")
        .select("a, b, summary, specific")
        .eq("specific", true)
        .or(`a.in.(${myIds.join(",")}),b.in.(${myIds.join(",")})`),
    ])
    : [{ data: [] }, { data: [] }];
  const myTitle = new Map(myDocPledges.map((p) => [p.id as number, p.title as string]));
  const rivalById = new Map(
    ((rivalPledges ?? []) as RivalPledge[]).map((p) => [p.id, p]),
  );
  /** 경쟁자별 겹친 쌍. 내 공약 제목 ↔ 그 사람 공약 제목. */
  const overlapBy = new Map<string, { mine: string; theirs: string; why: string | null }[]>();
  for (const o of (overlapRows ?? []) as PledgeOverlap[]) {
    const [mineId, theirId] = myTitle.has(o.a) ? [o.a, o.b] : [o.b, o.a];
    const theirs = rivalById.get(theirId);
    // 같은 선거구의 다른 사람이 아니면(다른 선거에서 온 쌍) 건너뛴다.
    if (!theirs || !myTitle.has(mineId) || !theirs.member_code) continue;
    const list = overlapBy.get(theirs.member_code) ?? [];
    list.push({ mine: myTitle.get(mineId)!, theirs: theirs.title, why: o.summary });
    overlapBy.set(theirs.member_code, list);
  }
  const rivalPledgeCount = new Map<string, number>();
  for (const p of (rivalPledges ?? []) as RivalPledge[]) {
    if (p.member_code) rivalPledgeCount.set(p.member_code, (rivalPledgeCount.get(p.member_code) ?? 0) + 1);
  }
  const expMonths = (expenseMonths ?? []) as { month: string; n: number; total: number }[];
  const expCount = expMonths.reduce((a, r) => a + r.n, 0);
  const expTotal = expMonths.reduce((a, r) => a + Number(r.total), 0);
  const statOf = new Map(
    ((issueStats ?? []) as AssetPeerStat[]).map((r) => [r.peer, r]),
  );
  const sidejobs = (sidejobRows ?? []) as Sidejob[];
  const trips = (tripRows ?? []) as Trip[];
  const research = (researchRows ?? []) as Research[];
  const studies = (studyRows ?? []) as Study[];
  const nav: { id: string; label: string }[] = [];
  if (att || s.vote_total > 0) nav.push({ id: "activity", label: "출결·표결" });
  nav.push({ id: "runs", label: "출마 이력" });
  if (assets.length) nav.push({ id: "asset", label: "재산" });
  if (sidejobs.length) nav.push({ id: "sidejob", label: "겸직" });
  if (trips.length) nav.push({ id: "trip", label: "국외활동" });
  if (research.length) nav.push({ id: "research", label: "연구단체" });
  if (studies.length) nav.push({ id: "study", label: "연구용역" });
  for (const eid of pledgeElections) {
    const isCur = eid === pledgeElections[0];
    for (const { key, title } of PLEDGE_SOURCES) {
      if (!(pledges ?? []).some((p) => p.election_id === eid && (p.source ?? "선거공보") === key)) continue;
      nav.push({
        id: `p-${eid}-${key}`,
        label: `${isCur ? "이번 임기" : `${electionYear(eid)}년`} ${title.split(" ")[0]}`,
      });
    }
  }
  if (hasBills(s)) nav.push({ id: "rep-sec", label: "대표발의" }, { id: "co-sec", label: "공동발의" });
  const cosign = (cosignRows ?? []) as Omit<Cosponsor, "a">[];
  if (showBills && cosign.length) nav.push({ id: "cosign", label: "함께 발의" });
  if (SHOW_RACE && raceRivals.length && myDocPledges.length)
    nav.push({ id: "race", label: "후보 공약 비교" });
  if (showBids && (districtBidTotal ?? 0) > 0) nav.push({ id: "bid", label: "발주 공사" });
  if (expCount > 0) nav.push({ id: "expense", label: "업무추진비" });

  // 발주 목록의 연도·쪽을 바꿔도 법안 목록의 필터·쪽은 그대로 둔다.
  const bidKeep = { rep: repFilter, repYear, repPage: String(repPage),
                    co: coFilter, coYear, coPage: String(coPage) };
  const bidLink = (next: Record<string, string>) => {
    const q = new URLSearchParams({ ...bidKeep, bidYear, bidPage: String(bidPage), ...next });
    for (const [k, v] of [...q]) if (!v || v === "1") q.delete(k);
    const qs = q.toString();
    return qs ? `?${qs}#bid` : "#bid";
  };

  // 맨 위 '공개 기록 요약'. 현직만 — 역대 인물은 지금 직위로 문장을 쓰면 틀린다.
  // 공약은 이번 당선의 것일 때만 싣는다(재보궐로 옮긴 사람은 앞 직위의 공약이 최근 것이다).
  const latestAsset = assets.find((a) => a.kind !== "퇴직");
  const assetPeer = latestAsset?.peer ? statOf.get(latestAsset.peer) : undefined;
  const lost = runs.find((c) => !c.elected && c.office === m.office && c.election_id < (term?.last_election ?? "")
    && shortDistrict(c.district) === shortDistrict(ownRace?.district)
    && (m.office !== "구시군의장" || c.sd_name === ownRace?.sd_name));
  const termPledges = (pledges ?? []).filter((p) => p.election_id === term?.last_election);
  const summary = stats?.is_incumbent ? summarize({
    name: m.name,
    office: m.office ?? "국회의원",
    district: isMP ? shortDistrict(m.district) : lastPart(m.district),
    sido: m.office === "구시군의장" ? shortDistrict(ownRace?.sd_name) : undefined,
    proportional: !isDistrictMP && isMP,
    mpCount: m.term_count,
    term,
    others: ((terms ?? []) as OfficeTerm[])
      .filter((t) => t.office !== m.office && t.office !== "국회의원" && t.last_district)
      .map((t) => {
        const won = runs.find((c) => c.elected && c.office === t.office && c.election_id === t.last_election);
        const title = headTitle(t.office, lastPart(t.last_district));
        return { title: t.office === "구시군의장" && won ? `${shortDistrict(won.sd_name)} ${title}` : title, wins: t.wins };
      }),
    lost: lost && { election_id: lost.election_id, vote_rate: lost.vote_rate },
    pledges: termPledges.length ? {
      election_id: term!.last_election!,
      bulletinOnly: termPledges.every((p) => p.source !== "공약서"),
      items: termPledges.map((p) => {
        const st = p.pledge_status as unknown as { status: string; decided_by: string } | null;
        return { id: p.id as number, title: p.title as string, status: st?.status ?? null, auto: st?.decided_by === "auto" };
      }),
      changes: (changedRows ?? []) as Parameters<typeof changeMarks>[0],
    } : undefined,
    bills: isMP ? { rep: s.rep_count, passed: s.rep_passed, pending: s.rep_pending } : undefined,
    attendance: isMP && att?.age === 22 && att.as_of ? {
      age: att.age, present: att.present, days: att.days, as_of: att.as_of,
      peers: (attPeers ?? []) as Pick<Attendance, "present" | "days">[],
    } : undefined,
    asset: latestAsset && {
      notice_date: latestAsset.notice_date,
      net: eok(latestAsset.total_now_k),
      first: !isMP && latestAsset.kind === "최초" && latestAsset.notice_date >= HEAD_TERM_START,
      peer: assetPeer && {
        label: latestAsset.peer!.startsWith("관보:") ? `같은 공개분의 ${peerLabel(latestAsset.peer)}` : "같은 공보에 실린 의원",
        n: assetPeer.n,
        median: eok(assetPeer.median_k),
      },
    },
  }) : null;

  const pic = photo(m.code, m.photo_url);

  // 구글이 이 페이지를 '인물' 로 인식해야 이름 검색에 걸린다. 라이브러리 없이 객체 하나.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: m.name,
    jobTitle: m.office ?? "국회의원",
    affiliation: lastPart(m.party) || undefined,
    image: m.photo_url || undefined,
    url: `${SITE}/m/${code}`,
  };

  return (
    <div className="space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: ldJson(jsonLd) }}
      />
      <div className="flex items-center gap-2">
        <Link href="/" className="text-xs text-muted hover:underline">
          ← 전체 목록
        </Link>
        <div className="ml-auto flex gap-1.5">
          <ShareButton title={`${m.name} · ${m.office ?? "국회의원"}`} />
          {/* 비교는 국회의원끼리만 한다. 단체장·교육감은 견줄 숫자가 공약 건수뿐이다. */}
          {isMP && <CompareButton code={code} name={m.name} />}
        </div>
      </div>

      <header className="flex gap-4 rounded-lg border border-line bg-card p-4">
        <span className="w-1.5 rounded-full" style={{ background: partyColor(m.party) }} />
        {pic && (
          <Image
            src={pic.src}
            unoptimized={pic.unoptimized}
            alt=""
            width={80}
            height={96}
            preload
            className="h-24 w-20 rounded object-cover"
          />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold">{m.name}</h1>
            {isMP && m.elect_type && (
              <span
                className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                  m.elect_type.includes("비례")
                    ? "bg-violet-600 text-white"
                    : "border border-line text-muted"
                }`}
              >
                {m.elect_type}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted">
            {[
              m.office,
              lastPart(m.party),
              lastPart(m.district),
              // 국회의원은 국회 선수와 대수를, 단체장·교육감은 '그 직위 선수 ·
              // 국회 N선' 을 적는다. 어느 쪽이든 하나만 적으면 반쪽이 된다.
              isMP && m.term_count && m.terms
                ? `${m.term_count} (${m.terms})`
                : termText(m.office, term?.wins, m.term_count),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {/* 같은 구에 갑·을·병이 있으면 유권자는 자기가 어느 선거구인지 모른다.
              공직선거법 [별표 1] 구역표를 그대로 적는다. 구 전체가 한 선거구인
              곳은 나눌 게 없어 값이 없다. */}
          {isDistrictMP && districtArea(m.district) && (
            <p className="mt-1 text-xs text-muted">
              <span className="text-muted/70">선거구역</span> {districtArea(m.district)}
            </p>
          )}
          {isMP && m.committees && (
            <p className="mt-1 text-xs text-muted">{m.committees}</p>
          )}
          {isMP && !!staffRows?.length && (
            <p className="mt-1 text-xs text-muted">
              <span className="text-muted/70">보좌진</span>{" "}
              {STAFF_ROLES.map((r) => [r, staffRows.filter((x) => x.role === r).length] as const)
                .filter(([, n]) => n > 0)
                .map(([r, n]) => `${r} ${n}`)
                .join(" · ")}
            </p>
          )}
          {term?.last_vote_rate != null && (
            <p className="mt-1 text-xs text-muted">
              {electionYear(term.last_election)}년 당선 · 득표율{" "}
              <b className="text-foreground">{term.last_vote_rate}%</b>
              {term.wins > 1 && (
                <> · {electionYear(term.first_election)}년부터 {term.wins}회 당선</>
              )}
            </p>
          )}
        </div>
      </header>

      {summary && (
        <section aria-labelledby="summary" className="space-y-2 rounded-lg border border-line bg-card p-4 text-sm leading-relaxed">
          <h2 id="summary" className="text-base font-semibold">{summary.heading}</h2>
          {summary.paragraphs.map((t) => <p key={t}>{t}</p>)}
          {summary.unknown && (
            <p className="text-xs text-muted">
              판단불가는 공개 기록만으로 확인할 수 없다는 뜻이며, 미이행이 아닙니다.{" "}
              <Link href="/rules" className="underline underline-offset-2 hover:text-foreground">판정 기준</Link>
            </p>
          )}
        </section>
      )}

      {/* 단체장에게 붙은 발의·표결은 지금 직위의 일이 아니라 국회의원 시절 기록이다.
          안 적으면 '부산시장 전재수 · 본회의 표결 참여 46%' 가 시장 일로 읽힌다.
          숨기지는 않는다 — 단체장 임기는 잴 데이터가 없고, 그 사람의 가장 최근
          측정 가능한 임기가 국회의원 임기다. 그게 이 서비스가 묻는 '지난 임기' 다. */}
      {!isMP && showBills && (
        <p className="rounded-lg border border-line bg-card px-4 py-2 text-xs text-muted">
          아래 발의·표결은 <b className="text-foreground">국회의원 시절</b> 기록입니다
          {m.terms && ` (${m.terms})`}. {m.office ?? "현직"}으로서 한 일은 공약으로 봅니다.
        </p>
      )}

      {/* 한눈에 보기. 여섯 칸을 3열로 — 예전 4열은 여섯 칸이 두 줄로 들쭉날쭉했다.
          의정활동(발의·출석·표결) → 공약 → 재산 순이고, 칸마다 그 근거 구획으로 내려간다.
          가결률은 따로 칸을 두지 않고 대표발의 칸에 붙인다 — 분모가 같은 숫자다. */}
      <section aria-label="한눈에 보기" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {showBills && (
          <>
            <Stat
              label="대표발의"
              value={s.rep_count}
              unit="건"
              sub={`가결 ${s.rep_passed} · 계류 ${s.rep_pending} · 가결률 ${pct(s.rep_passed, s.rep_count)}%`}
              href="#rep-sec"
            />
            <Stat label="공동발의" value={s.co_count} unit="건" href="#co-sec" />
          </>
        )}
        {att && (
          <Stat
            label="본회의 출석률"
            value={((att.present / (att.days || 1)) * 100).toFixed(1)}
            unit="%"
            sub={`제${att.age}대 ${att.present}/${att.days}일 · 결석 ${att.absent}`}
            href="#activity"
          />
        )}
        {/* 표결 기록이 없으면 칸을 비운다. 0% 로 두면 '한 번도 안 나왔다' 로
            읽히는데, 임기 중 들어온 의원은 국회 표결 API 명부에 아예 없다. */}
        {s.vote_total > 0 && (
          <Stat
            label="본회의 표결 참여"
            value={pct(attended, s.vote_total)}
            unit="%"
            sub={`${attended.toLocaleString("ko-KR")}/${s.vote_total.toLocaleString("ko-KR")}회`}
            href="#activity"
          />
        )}
        {showPledges && (
          <Stat
            label="공약"
            value={s.pledge_count}
            unit="건"
            // 이행률은 해석이고 발의·가결은 사실이다. 사실을 먼저 보여준다.
            // 대표발의가 없는 사람(단체장 등)에게 '발의 0 · 통과 0' 은 안 한 것처럼 읽혀 숨긴다.
            sub={
              s.pledge_law > 0 && s.rep_count > 0
                ? `법률로 재는 공약 ${s.pledge_law} · 발의 ${s.pledge_law_filed} · 통과 ${s.pledge_law_passed}`
                : nowStatus.size
                  ? `이번 임기 ${["완료", "진행", "미착수", "판단불가"].map((k) => `${k} ${nowStatus.get(k) ?? 0}`).join(" · ")}`
                  : "이행 판정 전"
            }
            href={nav.find((n) => n.id.startsWith("p-"))?.id ? `#${nav.find((n) => n.id.startsWith("p-"))!.id}` : undefined}
          />
        )}
        {assets.length > 0 && (
          <Stat
            label="순재산"
            value={eok(assets[0].total_now_k)}
            sub={`${assets[0].notice_date.slice(0, 7).replace("-", ".")} 신고 · 본인·배우자·직계 합`}
            href="#asset"
          />
        )}
      </section>

      {/* 출결은 표결이 없어도 있을 수 있어(임기 중 들어온 의원은 표결 API 명부에 없다)
          구획은 둘 중 하나만 있어도 연다. */}
      {(s.vote_total > 0 || att) && (
        <section id="activity" className="scroll-mt-14 space-y-5 rounded-lg border border-line bg-card p-4">
          <h2 className="text-base font-semibold">본회의 출결과 표결</h2>
          {atts.length > 0 && (
            <AttendanceBlock
              rows={atts}
              peers={((attPeers ?? []) as Pick<Attendance, "present" | "days">[])}
            />
          )}
          {s.vote_total > 0 && (
            <VoteBlock
              s={s}
              line={line}
              party={lastPart(m.party)}
              peers={(linePeers ?? []) as Pick<PartyLine, "party_counted" | "against_party">[]}
            />
          )}
        </section>
      )}

      {/* 목차. 한 사람 화면이 길다 — 공약이 선거마다 한 구획씩, 법안 목록 둘,
          후보 비교, 발주 수백 건. 게다가 이제 전부 펼쳐져 있어 더 길다.

          본문 카드와 확실히 달라 보여야 한다. 카드는 bg-card 에 실선 테두리인데
          여기는 페이지 배경색에 위아래 줄만 두고, 왼쪽에 '목차' 딱지를 붙이고,
          항목을 알약 모양으로 둔다. 읽는 것이 아니라 누르는 줄임을 모양으로 말한다.

          앵커 링크라 스크립트가 필요 없다. */}
      {nav.length > 2 && (
        <nav
          aria-label="목차"
          className="sticky top-0 z-20 -mx-4 border-y border-line bg-background/95 px-4 py-2 backdrop-blur"
        >
          <div className="flex items-center gap-2">
            <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted">
              <span aria-hidden className="flex flex-col gap-[3px]">
                <span className="block h-[2px] w-3 rounded bg-muted" />
                <span className="block h-[2px] w-3 rounded bg-muted" />
                <span className="block h-[2px] w-2 rounded bg-muted" />
              </span>
              목차
            </span>
            <span aria-hidden className="h-4 w-px shrink-0 bg-line" />
            <TocNav items={nav} />
          </div>
        </nav>
      )}

      <Section id="runs" title="출마 이력" count={runs.length}>
        {runs.length ? (
          <ul className="divide-y divide-line">
            {runs.map((c) => {
              const rivals = rivalsOf(c);
              return (
                <li key={c.id}>
                 <Fold
                  open={rivals.length > 0}
                  hint={`후보 ${rivals.length}명`}
                  head={
                  <span className="flex justify-between gap-3 px-4 py-2 text-sm">
                    <span className="min-w-0 truncate">
                      {[c.office, c.district, c.party].filter(Boolean).join(" · ")}
                      <span className="ml-2 text-xs text-muted">
                        {electionYear(c.election_id) || c.election_id}
                      </span>
                    </span>
                    <span className={c.elected ? "shrink-0 font-semibold" : "shrink-0 text-muted"}>
                      {c.vote_rate != null && `${c.vote_rate}% `}
                      {/* 당선인데 득표율이 없는 건 두 경우뿐이다. 비례대표는 정당 명부로
                          뽑혀 개인 득표가 아예 없고, 단독 출마는 개표를 하지 않는다.
                          '0%' 로 보이면 거짓말이므로 이유를 적는다. */}
                      {c.elected && c.vote_rate == null
                        ? c.district === "비례대표" ? "명부 당선" : "무투표당선"
                        : c.elected ? "당선" : "낙선"}
                    </span>
                  </span>
                  }
                 >
                    <div className="px-4 pb-2">
                      <ul className="space-y-0.5">
                        {rivals.map((r) => (
                          <li key={r.id} className="flex gap-2 text-xs text-muted">
                            <span
                              className="mt-1 h-2 w-2 shrink-0 rounded-full"
                              style={{ background: partyColor(r.party) }}
                            />
                            <span className="min-w-0 truncate">
                              {r.giho && <span className="mr-1">기호 {r.giho}</span>}
                              {/* 이 서비스에 페이지가 있는 사람만 링크한다 (당선 이력이 있는 사람) */}
                              {r.member_code ? (
                                <Link
                                  href={`/m/${r.member_code}`}
                                  className="text-foreground underline underline-offset-2"
                                >
                                  {r.name}
                                </Link>
                              ) : (
                                <b className="text-foreground">{r.name}</b>
                              )}
                              <span className="ml-1">{lastPart(r.party)}</span>
                            </span>
                            <span className="ml-auto flex shrink-0 gap-2">
                              <span>
                                {r.vote_rate != null ? `${r.vote_rate}%` : ""}
                                {r.elected ? " 당선" : ""}
                              </span>
                              {/* 같은 선거구에서 맞붙은 사람이 비교 상대로 가장
                                  자연스럽다. 드롭다운에서 558명 중 찾을 필요가 없다. */}
                              {r.member_code && isMP && c.sg_typecode === "2" && (
                                <Link
                                  href={`/compare?a=${code}&b=${r.member_code}`}
                                  className="underline underline-offset-2 hover:text-foreground"
                                >
                                  비교
                                </Link>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1 text-xs text-muted">
                        득표율은 선관위 개표 정보의 득표수 ÷ 유효투표수입니다. 등록 후
                        사퇴한 후보는 개표에 집계되지 않아 비어 있습니다.
                      </p>
                    </div>
                 </Fold>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 py-3 text-sm text-muted">아직 출마 이력이 없습니다.</p>
        )}
      </Section>

      {assets.length > 0 && <AssetSection rows={assets} stats={statOf} />}
      {sidejobs.length > 0 && <SidejobSection rows={sidejobs} />}
      {trips.length > 0 && <TripSection rows={trips} name={m.name} />}
      {research.length > 0 && <ResearchSection rows={research} />}
      {studies.length > 0 && <StudySection rows={studies} name={m.name} />}

      {/* 선거별로 먼저 나눈다. N선 의원의 지난 임기 공약이 이번 임기 공약과 섞이면
          '지난 임기에 약속한 걸 지켰나' 라는 이 서비스의 질문 자체가 성립하지 않는다. */}
      {pledgeElections.map((eid) => {
        const run = runs.find((c) => c.election_id === eid);
        const isCurrent = eid === pledgeElections[0];
        return PLEDGE_SOURCES.map(({ key, title, note }) => {
        const list = (pledges ?? []).filter(
          (p) => p.election_id === eid && (p.source ?? "선거공보") === key,
        );
        if (!list.length) return null;
        // 대표공약은 선관위 API 로 받은 것이라 PDF 가 없다. 선거공보만 원문이 있다.
        const pdf = pdfBy.get(`${eid}|${key}`);
        const when = [
          electionYear(eid) ? `${electionYear(eid)}년` : eid,
          run && !isCurrent ? [run.office, lastPart(run.district)].filter(Boolean).join(" ") : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Section
            key={`${eid}-${key}`}
            id={`p-${eid}-${key}`}
            // 지난 임기가 여럿인 사람이 있다. 전재수는 2020·2016 선거가 둘 다
            // 있어서 '지난 임기 공약' 이 두 개로 나온다. 접혀 있으면 안내문의
            // 연도가 안 보이므로 제목에 붙여 구별한다.
            title={`${isCurrent ? "이번 임기" : `지난 임기(${electionYear(eid)})`} ${title}`}
            count={list.length}
            // 이번 임기 공약은 펼쳐 둔다. 이 서비스에 온 이유가 그것이라 접어 두면
            // 한 번 더 눌러야 한다. 지난 임기는 접는다.
            //
            // 단체장·교육감은 대표공약(공약서)만 펼친다. 그 아래 선거공보 공약이
            // 수십 건 더 있어서 둘 다 펼치면 화면이 공약 목록으로만 채워진다.
            // 국회의원은 공약서가 없어(선관위 공약서 API 대상이 아니다) 선거공보가
            // 유일한 공약이므로 그것을 펼친다.
            fold={!isCurrent || (!isMP && key !== "공약서")}
          >
            <p className="border-b border-line bg-background/40 px-4 py-2 text-xs text-muted">
              <b className="text-foreground">{when}</b> 선거 · {note}{" "}
              {pdf && (
                <>
                  <a
                    href={pdf}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-foreground underline underline-offset-2"
                  >
                    선거공보 원문(PDF)
                  </a>
                  {" · "}
                </>
              )}
              <Link href="/rules" className="underline underline-offset-2">
                판정 기준
              </Link>
            </p>
            <PledgeStatusBar
              statuses={list.map((p) =>
                ((p.pledge_status as unknown as { status: string } | null)?.status) ?? "미판정")}
            />
            <MoreDetails label={`공약 ${list.length}건 하나씩 보기`}>
            <ul className="divide-y divide-line">
            {list.map((p) => {
              const st = p.pledge_status as unknown as
                { status: string; decided_by: string; note: string | null } | null;
              // 지난 임기 공약의 예전 근거는 싣지 않는다(공약 상세와 같음).
              const ev = (st?.note === "past_term" ? [] : p.pledge_evidence ?? []) as unknown as {
                kind: string; ref_id: string; summary: string | null; review: string | null;
              }[];
              const checked = reviewCount(ev.map((e) => e.review));
              return (
                <li key={p.id}>
                  <Fold
                    open={!!p.body || ev.length > 0 || !!st}
                    hint="원문"
                    head={
                      <span className="flex gap-3 px-4 py-3 text-sm">
                        {st ? (
                          <span className="shrink-0">
                            <StatusBadge status={st.status} auto={st.decided_by !== "reviewer"} />
                            {changedOn.has(p.id) && (
                              <span className="block text-[11px] text-muted">{changedOn.get(p.id)}</span>
                            )}
                          </span>
                        ) : (
                          <span className="mt-0.5 shrink-0 text-xs text-muted">미판정</span>
                        )}
                        <span className="min-w-0">
                          <span className="block text-xs text-muted">
                            {[p.category, ...(p.kinds ?? []).map((k: string) => KIND_LABEL[k] ?? k)]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <span className="block font-medium">{p.title}</span>
                          {st?.note && (
                            <span className="mt-0.5 block text-xs text-muted">{noteText(st.note, run?.office)}</span>
                          )}
                          {checked && <span className="block text-[11px] text-muted">{checked}</span>}
                        </span>
                      </span>
                    }
                  >
                    <div className="space-y-1.5 px-4 pb-3 pl-[4.25rem] text-xs">
                      {ev.map((e) => {
                        const o = e.kind === "ordin" ? ordinBy.get(e.ref_id) : undefined;
                        const bd = e.kind === "bid" ? bidBy.get(e.ref_id) : undefined;
                        return (
                          <div key={`${e.kind}:${e.ref_id}`}>
                            {bd ? (
                              <a
                                href={bd.url ?? "#"}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-foreground underline underline-offset-2"
                              >
                                발주 공고 · {bd.name}
                                {bd.budget
                                  ? ` (${eok(bd.budget / 1000)})`
                                  : ""}
                              </a>
                            ) : o ? (
                              <a
                                href={o.url ?? "#"}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-foreground underline underline-offset-2"
                              >
                                근거 조례 · {o.name}
                                {o.rr_kind && ` (${o.rr_kind})`}
                              </a>
                            ) : (
                              <Link
                                href={`/bill/${e.ref_id}`}
                                className="text-foreground underline underline-offset-2"
                              >
                                근거 법안
                              </Link>
                            )}
                            {e.summary && <span className="ml-1 text-muted">{e.summary}</span>}
                          </div>
                        );
                      })}
                      {p.body && <p className="whitespace-pre-wrap text-muted">{p.body}</p>}
                      {pledgeHasDetail({
                        status: st?.status, note: st?.note,
                        evidenceCount: (p.pledge_evidence ?? []).length, changed: changedIds.has(p.id),
                      }) && (
                        <Link href={`/pledge/${p.id}`} className="inline-block text-foreground underline underline-offset-2">
                          판정 이력·원문 근거 →
                        </Link>
                      )}
                    </div>
                  </Fold>
                </li>
              );
            })}
            </ul>
            </MoreDetails>
          </Section>
        );
        });
      })}

      {!pledges?.length && (
        <Section title="공약" count={0}>
          <p className="px-4 py-3 text-sm text-muted">아직 공약 데이터가 없습니다.</p>
        </Section>
      )}

      {showBills && (
        <>
          <Section id="rep-sec" title="대표발의 법안" count={s.rep_count}>
            <BillList
              bills={(repBills ?? []) as Bill[]}
              total={repTotal ?? 0}
              param="rep"
              pageParam="repPage"
              filter={repFilter}
              year={repYear}
              years={years}
              page={repPage}
              keep={{ co: coFilter, coYear, coPage: String(coPage) }}
            />
          </Section>

          <Section id="co-sec" title="공동발의 법안" count={s.co_count}>
            <BillList
              bills={(coBills ?? []) as Bill[]}
              total={coTotal ?? 0}
              param="co"
              pageParam="coPage"
              filter={coFilter}
              year={coYear}
              years={years}
              page={coPage}
              keep={{ rep: repFilter, repYear, repPage: String(repPage) }}
            />
          </Section>

          {cosign.length > 0 && (
            <Section id="cosign" title="대표발의 법안에 자주 이름을 올린 의원" count={cosign.length}>
              <p className="border-b border-line px-4 py-2 text-xs leading-5 text-muted">
                {m.name} 의원이 대표발의한 법안 {cosign[0].nrep}건에 공동발의자로 이름을 올린 횟수입니다(현직
                국회의원만). 법안은 의원 10명 이상이 함께해야 낼 수 있어 서명을 주고받는 일이 흔합니다 —
                친분이나 계파를 뜻하지 않습니다.{" "}
                <Link href={`/network#${code}`} className="underline underline-offset-2 hover:text-foreground">
                  관계도에서 보기
                </Link>
              </p>
              <ul className="divide-y divide-line">
                {cosign.map((c) => (
                  <li key={c.b} className="flex items-baseline gap-2 px-4 py-2.5 text-sm">
                    <Link href={`/m/${c.b}`} className="font-medium hover:underline">{c.b_name}</Link>
                    <span className="text-xs text-muted">{partyLine(c.b_party)}</span>
                    <span className="ml-auto tabular-nums">
                      {c.n}건 <span className="text-xs text-muted">({pct(c.n, c.nrep)}%)</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}

      {/* specific=true 인 쌍만 보인다. 양쪽이 다 포괄적 표어이면 '살기 좋은 수영구' 와
          '건강도시 수영' 이 이어져 읽는 사람이 새로 아는 게 없다.

          정의를 두 번 넓혀 봤다가 두 번 다 되돌렸다. 아깝게 버려진 것(영도 빈집 정비,
          화천댐 물 주권)을 살리려 했는데, 통과율이 79%→99%→97% 로 오르는 동안 품질은
          15/16 → 9/16 → 32/40 으로 떨어졌다. 처음 정의가 제일 좋았다.

          지금은 처음 정의에 실패 사례만 false 예시로 더했다('청년 농업인 정착 지원',
          '노인 복지 시설 확충'). 40쌍 표본에서 35쌍이 확인 가능한 것을 가리켰다 —
          47번 국도 군포 구간 지하화, 서대구역 역세권, 김해공공의료원, 캠프조지 후적지.
          기준선(35/40)에 딱 걸쳤다. 아슬아슬하다고 기준을 올리는 것도 내리는 것과
          같은 잘못이라 그대로 간다.

          confidence 로는 못 거른다 — 0.85 이상에도 표어끼리가 섞여 있었다. 막연한
          근거 문구는 모델에게 맡기지 않고 judge.py 의 vague() 가 기계로 막는다. */}
      {SHOW_RACE && !!raceRivals.length && !!myDocPledges.length && (
        <Section id="race" title="같은 선거구 후보와 공약 비교" count={raceRivals.length} fold>
          <p className="border-b border-line px-4 py-2 text-xs text-muted">
            한 지역에 나온 후보들의 공약은 비슷비슷합니다. 무엇이 같은지 먼저 갈라야 무엇이
            다른지 보입니다. <b>공약서에 낸 대표공약끼리</b> 비교합니다 — 선거공보 전체 공약은
            낙선자 것이 공개되지 않아 넣지 않습니다.
          </p>
          <ul className="divide-y divide-line">
            {raceRivals.map((r) => {
              const pairs = (r.member_code && overlapBy.get(r.member_code)) || [];
              const n = (r.member_code && rivalPledgeCount.get(r.member_code)) || 0;
              return (
                <li key={r.id}>
                  <Fold
                    open={!!pairs.length}
                    hint={`겹친 공약 ${pairs.length}`}
                    head={
                      <span className="block px-4 py-2.5 text-sm">
                        <span className="font-medium">{r.name}</span>
                        <span className="ml-1.5 text-xs text-muted">
                          {[lastPart(r.party), r.vote_rate != null ? `${r.vote_rate}%` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {/* 자료가 없는 것과 안 겹치는 것은 다르다. 그대로 적는다. */}
                          {n === 0
                            ? "공약서 자료가 없습니다"
                            : pairs.length === 0
                              ? `대표공약 ${n}개 — 겹치는 공약이 없습니다`
                              : `대표공약 ${n}개 중 ${pairs.length}개가 겹칩니다`}
                        </span>
                      </span>
                    }
                  >
                    <ul className="space-y-2 px-4 pb-3 text-xs">
                      {pairs.map((x, i) => (
                        <li key={i} className="rounded border border-line/70 p-2">
                          <span className="block">
                            <b className="text-muted">{m.name}</b> {x.mine}
                          </span>
                          <span className="mt-0.5 block">
                            <b className="text-muted">{r.name}</b> {x.theirs}
                          </span>
                          {x.why && <span className="mt-1 block text-muted">{x.why}</span>}
                        </li>
                      ))}
                    </ul>
                  </Fold>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {showBids && (
        <Section
          id="bid"
          title={isMP ? "지역구에서 발주된 공공 공사" : "임기 중 발주한 공공 공사"}
          count={districtBidTotal ?? 0}
          fold
        >
          {/* 두 경우의 뜻이 달라 문구도 달라야 한다. 의원은 남이 발주한 것을
              지역으로 묶어 보여 주는 것이고, 단체장은 자기 기관이 낸 것이다. */}
          <p className="border-b border-line bg-background/40 px-4 py-2 text-xs text-muted">
            {isMP ? (
              <>
                <b className="text-foreground">이 의원이 해낸 일이라는 뜻이 아닙니다.</b>{" "}
                국회의원에게는 예산 편성권도 발주 권한도 없습니다. 같은 지역에 시장·군수·
                구청장이 따로 있고, 한 시군구를 여러 의원이 나눠 맡기도 합니다. 지역구
                안에서 임기 중 무엇이 발주됐는지를 사실 그대로만 적습니다.
              </>
            ) : (
              <>
                {/* 조사는 받침에 따라 갈리는데 기관명 끝 글자가 제각각이다
                    ('강남구가' / '교육청이'). 받침과 무관한 '에서' 로 쓴다. */}
                {m.name} 취임 후 <b className="text-foreground">{headOrg}</b>에서 낸 공사
                입찰공고입니다. 발주기관의 장이라는 점에서 국회의원보다는 가깝지만,{" "}
                <b className="text-foreground">이 사람이 해낸 일이라는 뜻은 아닙니다.</b>{" "}
                공공 공사는 예산 편성부터 발주까지 보통 1년이 넘게 걸려, 지금 목록의
                대부분은 전임자가 준비한 사업입니다. 발주는 착공이지 준공도 아닙니다.
              </>
            )}{" "}
            공약과 연결하지 않으며 이행 판정에도 쓰지 않습니다. 지방자치단체가 발주한
            1억 원 이상 공사만 담았습니다.
          </p>
          {/* 연도로 좁히고 쪽을 넘겨 전체를 볼 수 있게 한다. 예전에는 금액 큰
              30건만 보여 주고 나머지는 볼 길이 없었다. */}
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-2">
            <span className="mr-1 text-xs text-muted">공고 연도</span>
            {[{ key: "", label: "전체" }, ...bidYears.map((y) => ({ key: y, label: `${y}년` }))].map((y) => (
              <Link
                key={y.key}
                href={bidLink({ bidYear: y.key, bidPage: "1" })}
                className={`rounded px-2 py-1 text-xs ${
                  bidYear === y.key ? "bg-foreground text-background" : "text-muted hover:text-foreground"
                }`}
              >
                {y.label}
              </Link>
            ))}
            <span className="ml-auto text-xs text-muted">
              {(districtBidTotal ?? 0).toLocaleString()}건
            </span>
          </div>
          {!districtBids?.length ? (
            <p className="px-4 py-3 text-sm text-muted">해당 연도에 발주된 공사가 없습니다.</p>
          ) : (
          <ul className="divide-y divide-line">
            {(districtBids as DistrictBid[]).map((b) => {
              // 임기 시작 1년 안에 나온 공고는 전임 임기에 준비된 것일 수 있다.
              // 공공 공사는 예산 편성부터 발주까지 보통 1년 넘게 걸린다.
              const early =
                !!b.notice_at
                && b.notice_at < (isMP ? MP_TERM_EARLY_UNTIL : HEAD_TERM_EARLY_UNTIL);
              return (
                <li key={b.id} className="px-4 py-2 text-sm">
                  <a
                    href={b.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {b.name}
                  </a>
                  <span className="mt-0.5 block text-xs text-muted">
                    {[
                      b.notice_at,
                      b.budget ? eok(b.budget / 1000) : null,
                      b.org,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {early && (
                      <span className="ml-1 rounded border border-line px-1 py-0.5 text-[11px]">
                        임기 초 발주 — 전임 임기에 준비된 것일 수 있습니다
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          )}
          <BidPager total={districtBidTotal ?? 0} year={bidYear} page={bidPage} keep={bidKeep} />
        </Section>
      )}

      {expCount > 0 && (
        <Section id="expense" title="취임 후 업무추진비" count={expCount} fold>
          <p className="border-b border-line bg-background/40 px-4 py-2 text-xs text-muted">
            {headOrg} 누리집에 공개된 {m.name}의 업무추진비 카드·현금 사용 내역을 옮겨 적었습니다.
            취임({HEAD_TERM_START}) 전 사용분은 전임자의 것이라 뺐습니다. 판정이 아니라 사실입니다 —
            간담회·직원 격려 자체는 정해진 용도입니다. 공개 주기가 기관마다 달라(주·달·분기) 최근 몇 달은
            아직 올라오지 않았을 수 있습니다. 동석자 이름은 원문에도 없습니다.
          </p>
          <div className="border-b border-line px-4 py-3 text-sm">
            <b>{expCount.toLocaleString()}건</b> · 합계 <b>{won(expTotal)}</b>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {expMonths.map((r) => (
                <li key={r.month}>
                  {r.month.slice(0, 7)} · {r.n}건 · {won(Number(r.total))}
                </li>
              ))}
            </ul>
          </div>
          <ul className="divide-y divide-line">
            {(expenseRows ?? []).map((e) => (
              <li key={`${e.source_url}|${e.seq}`} className="px-4 py-2 text-sm">
                {e.purpose ?? "(목적 미기재)"}
                <span className="mt-0.5 block text-xs text-muted">
                  {[
                    // 시간을 안 적는 시도가 많다(0시로 저장). 자정으로 읽히지 않게 날짜만 쓴다.
                    String(e.used_at).slice(0, 16).replace("T", " ").replace(/ 00:00$/, ""),
                    e.place,
                    e.headcount ? `${e.headcount}명` : null,
                    `${Number(e.amount).toLocaleString()}원`,
                  ].filter(Boolean).join(" · ")}{" "}
                  <a href={e.source_url} target="_blank" rel="noopener noreferrer" className="underline">
                    원문
                  </a>
                </span>
              </li>
            ))}
          </ul>
          {expCount > EXPENSE_SHOW && (
            <p className="border-t border-line px-4 py-2 text-xs text-muted">
              최근 {EXPENSE_SHOW}건만 보여 줍니다. 나머지는 각 줄의 원문에서 볼 수 있습니다.
            </p>
          )}
        </Section>
      )}
    </div>
  );
}

/** 원 → '1,234만 원'. 업무추진비는 한 달에 수백만~수천만 원이라 만 원 단위면 충분하다. */
const won = (n: number) => `${Math.round(n / 10000).toLocaleString()}만 원`;

/** 소속 정당 다수와 다른 표. 판정이 아니라 셈이다 — 당과 달리 던진 게 좋은지
 *  나쁜지는 의안마다 다르다. 그래서 '이탈' 같은 말을 쓰지 않는다.
 *  셀 수 없는 경우를 0 으로 두지 않고 이유를 적는다. 0 은 '늘 당과 같이 던졌다' 로 읽힌다. */
function PartyLineNote({ line, party }: { line: PartyLine | null; party: string }) {
  let body: React.ReactNode;
  if (!party || party === "무소속") {
    body = "무소속이라 정당 다수와 견주지 않습니다.";
  } else if (!line || !line.party_counted) {
    body = `${party}에서 함께 표를 던진 의원이 3명 미만이라 정당 다수를 정할 수 없습니다.`;
  } else {
    body = (
      <>
        {party} 다수와 다른 표{" "}
        <b className="text-foreground">{line.against_party.toLocaleString("ko-KR")}</b>번
        <span className="ml-1">
          (견줄 수 있었던 {line.party_counted.toLocaleString("ko-KR")}표 중{" "}
          {/* 소수 첫째 자리까지. 3/1,751 이 '0%' 로 보이면 한 번도 안 달랐다로 읽힌다. */}
          {((line.against_party / line.party_counted) * 100).toFixed(1)}%)
        </span>
      </>
    );
  }
  return (
    <p className="mt-2 text-xs text-muted">
      {body}{" "}
      <Link href="/rules#party-line" className="underline underline-offset-2 hover:text-foreground">
        어떻게 세나
      </Link>
    </p>
  );
}

/** 출결 다섯 칸. 쌓는 순서는 출석 → 사유 있는 결석 → 무단 결석이고, 색은 이 순서로
 *  이웃할 때 색맹 검증을 통과한 조합이다(globals.css 주석). 순서를 바꾸면 다시 검증한다. */
const attParts = (a: Attendance): Part[] => [
  { key: "present", label: "출석", value: a.present, color: "var(--viz-1)" },
  { key: "report", label: "결석신고서", value: a.absence_report, color: "var(--viz-5)" },
  { key: "leave", label: "청가", value: a.leave, color: "var(--viz-4)" },
  { key: "trip", label: "출장", value: a.trip, color: "var(--viz-3)" },
  { key: "absent", label: "결석", value: a.absent, color: "var(--viz-2)" },
];

/** 본회의 출결 누적 — 대수마다 막대 하나, 최근 대수에는 다른 의원들 사이 위치를 붙인다.
 *  무단 결석과 사유 있는 결석을 가르는 것이 표결 '불참' 과 다른 점이다. */
function AttendanceBlock({ rows, peers }: {
  rows: Attendance[]; peers: Pick<Attendance, "present" | "days">[];
}) {
  const cur = rows[0];
  // 임기 중에 들어온 의원은 회의일수가 적어 비율이 튄다. 전체 회의일의 절반 이상인 사람만.
  const full = Math.max(...peers.map((p) => p.days), cur.days);
  const rates = peers.filter((p) => p.days >= full / 2).map((p) => p.present / p.days);
  const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted">출결 · 본회의 회의일 기준</h3>
      <div className="mt-2 space-y-3">
        {rows.map((a, i) => (
          <div key={a.age}>
            <p className="mb-1 flex justify-between text-xs">
              <span>
                제{a.age}대 <span className="text-muted">· 제{a.session_no}회{a.as_of ? `(${a.as_of.replaceAll("-", ".")})` : ""}까지 {a.days}일</span>
              </span>
              <span className="text-muted">
                출석률 <b className="text-foreground">{pctFmt(a.present / (a.days || 1))}</b>
              </span>
            </p>
            <StackBar parts={attParts(a)} unit="일" ariaLabel={`제${a.age}대 본회의 출결`} />
            {i === 0 && rates.length > 10 && (
              <Strip
                values={rates}
                mine={a.present / (a.days || 1)}
                domain={[Math.min(...rates, a.present / (a.days || 1)), 1]}
                format={pctFmt}
                caption={`제${a.age}대 의원 ${rates.length}명의 출석률`}
                lowLabel="낮음"
                highLabel="높음"
              />
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">
        {cur.source_url && (
          <a href={cur.source_url} className="underline underline-offset-2 hover:text-foreground">원문</a>
        )}{" "}
        <Link href="/rules#attendance" className="underline underline-offset-2 hover:text-foreground">
          청가·출장·결석신고서란
        </Link>
      </p>
    </div>
  );
}

/** 본회의 표결 네 칸(찬성·반대·기권·불참)과, 정당 다수와 다른 표의 위치.
 *  색 순서는 재산 구성 막대와 같은 검증된 네 색이다. */
function VoteBlock({ s, line, party, peers }: {
  s: MemberStats; line: PartyLine | null; party: string;
  peers: Pick<PartyLine, "party_counted" | "against_party">[];
}) {
  const rates = peers.map((p) => p.against_party / p.party_counted);
  const mine = line?.party_counted ? line.against_party / line.party_counted : null;
  const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <div>
      <h3 className="text-xs font-semibold text-muted">표결 · 본회의 표결 {s.vote_total.toLocaleString("ko-KR")}건</h3>
      <div className="mt-2">
        <StackBar
          unit="번"
          ariaLabel="본회의 표결"
          parts={[
            { key: "yes", label: "찬성", value: s.vote_yes, color: "var(--viz-1)" },
            { key: "no", label: "반대", value: s.vote_no, color: "var(--viz-2)" },
            { key: "blank", label: "기권", value: s.vote_blank, color: "var(--viz-3)" },
            { key: "absent", label: "불참", value: s.vote_absent, color: "var(--viz-4)" },
          ]}
        />
      </div>
      <PartyLineNote line={line} party={party} />
      {mine != null && rates.length > 10 && (
        <Strip
          values={rates}
          mine={mine}
          domain={[0, Math.max(...rates, mine)]}
          format={pctFmt}
          caption={`의원 ${rates.length}명의 '정당 다수와 다른 표' 비율`}
          lowLabel="당과 같이"
          highLabel="당과 다르게"
        />
      )}
    </div>
  );
}

/** 겸직 결정 내역. 허용된 것이 대부분이라, 불가·사직권고만 색을 입혀 눈에 띄게 한다. */
function SidejobSection({ rows }: { rows: Sidejob[] }) {
  const flagged = rows.filter((r) => r.decision_kind !== "허용").length;
  return (
    <Section id="sidejob" title="겸직 신고" count={rows.length}>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        국회법 제29조에 따라 의원이 신고한 다른 직과, 국회의장이 정해 공개한 허용 여부입니다.
        {flagged > 0 && (
          <>
            {" "}이 중 <b className="text-foreground">{flagged}건</b>은 겸직 불가 또는 사직 권고를 받았습니다.
            이 경우 통보일부터 3개월 안에 그 직을 휴직하거나 사직해야 하지만(국회법 제29조 제6항),{" "}
            <b className="text-foreground">실제로 그만뒀는지는 공개 자료에 없습니다.</b>
          </>
        )}{" "}
        <Link href="/rules#sidejob" className="underline underline-offset-2 hover:text-foreground">결정 내용 읽는 법</Link>
      </p>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2 text-sm">
            <span className="min-w-0">
              <span className="block">{[r.org, r.position].filter(Boolean).join(" · ")}</span>
              <span className="block text-xs text-muted">
                제{r.age}대{r.opened_at ? ` · ${r.opened_at.replaceAll("-", ".")} 공개` : ""}
                {/* 원문을 늘 적는다. '겸직 불가(현재 진행 중인 강의에 대해서는 가능)' 처럼
                    단서가 붙은 결정이 있어 배지만으로는 빠지는 게 있다. */}
                {r.decision ? ` · ${r.decision}` : ""}
              </span>
            </span>
            {r.decision_kind === "허용" ? (
              <span className="shrink-0 text-xs text-muted">허용</span>
            ) : (
              <span
                title={r.decision ?? undefined}
                className="shrink-0 rounded border border-red-600/40 bg-red-600/10 px-1.5 py-0.5 text-xs text-red-700 dark:text-red-400"
              >
                {r.decision_kind === "사직권고" ? "사직 권고" : "겸직 불가"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** 직무상 국외활동 신고(국회의원윤리실천규범). 경비를 누가 댔는지가 이 표의 핵심이라
 *  원문 그대로 적는다 — '자비', '외교부(국가기관)', '대만 정부' 처럼 제각각이라 가르지 않는다. */
function TripSection({ rows, name }: { rows: Trip[]; name: string }) {
  const unreported = rows.filter((r) => r.reported === false).length;
  return (
    <Section id="trip" title="직무상 국외활동" count={rows.length}>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        국회의원윤리실천규범에 따라 신고해 국회가 공개한 직무상 국외활동입니다. 경비를 댄 곳과
        결과보고서 제출 여부는 공개 원문 그대로 옮겼습니다.
        {unreported > 0 && <> 이 중 <b className="text-foreground">{unreported}건</b>은 결과보고서가 &lsquo;무&rsquo;로 공개돼 있습니다.</>}{" "}
        <Link href="/rules#trip" className="underline underline-offset-2 hover:text-foreground">읽는 법</Link>
      </p>
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const others = (r.companions ?? "").split(",").map((v) => v.trim()).filter((v) => v && v !== name);
          return (
            <li key={r.id} className="px-4 py-2.5 text-sm">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0 font-medium">{r.destination ?? "행선지 미기재"}</span>
                {/* 원문 일정은 '2021. 4.11~ 4.13' 처럼 제각각이라 읽은 날짜로 적고 원문은 title 에 둔다. */}
                <span className="shrink-0 text-xs text-muted tabular-nums" title={r.period ?? undefined}>
                  {r.start_on
                    ? `${r.start_on.replaceAll("-", ".")}${r.end_on && r.end_on !== r.start_on ? `–${r.end_on.slice(r.end_on.slice(0, 4) === r.start_on.slice(0, 4) ? 5 : 0).replaceAll("-", ".")}` : ""}`
                    : r.period}
                </span>
              </div>
              {r.purpose && <p className="mt-0.5 leading-6">{r.purpose}</p>}
              <p className="mt-0.5 text-xs text-muted">
                제{r.age}대 · 경비 <b className="font-semibold text-foreground">{r.funder ?? "미기재"}</b>
                {" · "}결과보고서 {r.reported ? "제출" : "무"}
                {others.length > 0 && <> · 함께: {others.join(", ")}</>}
              </p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

const STUDY_SOURCE =
  "https://open.assembly.go.kr/portal/data/service/selectServicePage.do?infId=O8685D0008489413266&infSeq=1";

/** 소규모 연구용역 결과보고서. 의원실 예산으로 무엇을 연구·조사시켰는지의 목록이다.
 *  금액은 공개되지 않아 싣지 않는다. 종류별 건수만 늘 보이고 한 건 한 건은 접는다. */
function StudySection({ rows, name }: { rows: Study[]; name: string }) {
  const byKind = new Map<string, number>();
  for (const r of rows) {
    const k = (r.kind ?? "기타").replace(/\s+/g, "");
    byKind.set(k, (byKind.get(k) ?? 0) + 1);
  }
  return (
    <Section id="study" title="연구용역 결과보고서" count={rows.length}>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        의원실 예산으로 발주한 연구·조사의 결과보고서 목록입니다.
        <b className="text-foreground"> 계약 금액은 공개되지 않습니다.</b> 보고서 원문은{" "}
        <a href={STUDY_SOURCE} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
          열린국회정보 ↗
        </a>
        에서 받을 수 있습니다.{" "}
        <Link href="/rules#study" className="underline underline-offset-2 hover:text-foreground">읽는 법</Link>
      </p>
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-sm">
        {[...byKind].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
          <span key={k}>{k} <b className="font-semibold">{n}건</b></span>
        ))}
      </p>
      <MoreDetails label={`보고서 ${rows.length}건 목록 보기`}>
        <ul className="divide-y divide-line">
          {rows.map((r) => {
            const others = (r.requesters ?? "").replace(/의원|공동/g, "").split(/[,\s]+/)
              .filter((v) => v && !v.startsWith(name));
            return (
              <li key={r.id} className="px-4 py-2 text-sm">
                <span className="block leading-6">{r.title}</span>
                <span className="block text-xs text-muted">
                  제{r.age}대{r.year ? ` · ${r.year}년` : ""}{r.quarter ? ` ${r.quarter}분기` : ""}
                  {r.kind ? ` · ${r.kind}` : ""}
                  {others.length > 0 && ` · 공동 발주: ${others.join(", ")}`}
                </span>
              </li>
            );
          })}
        </ul>
      </MoreDetails>
    </Section>
  );
}

const RESEARCH_ROLE: Record<string, string> = { 대표: "대표의원", 연구책임: "연구책임의원" };

/** 의원 연구단체. 어느 정책 분야를 함께 공부하겠다고 국회에 등록했는지 — 분야와 연구목적은
 *  등록 원문 그대로다. 대표·연구책임을 맡은 단체를 위로 올린다. */
function ResearchSection({ rows }: { rows: Research[] }) {
  const led = rows.filter((r) => r.role !== "구성").length;
  const sorted = [...rows].sort((a, b) => b.age - a.age || Number(a.role === "구성") - Number(b.role === "구성"));
  return (
    <Section id="research" title="의원 연구단체" count={rows.length}>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        의원들이 정책 분야별로 모여 국회에 등록한 연구단체입니다.
        {led > 0 && <> 이 중 <b className="text-foreground">{led}곳</b>에서 대표 또는 연구책임을 맡았습니다.</>}{" "}
        <Link href="/rules#research" className="underline underline-offset-2 hover:text-foreground">읽는 법</Link>
      </p>
      <ul className="divide-y divide-line">
        {sorted.map((r) => (
          <li key={r.id} className="px-4 py-2.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-medium">
                {r.link_url ? (
                  <a href={r.link_url} target="_blank" rel="noopener noreferrer"
                     className="underline-offset-2 hover:underline">
                    {r.group_name} <span aria-hidden className="text-xs text-muted">↗</span>
                  </a>
                ) : r.group_name}
              </span>
              {RESEARCH_ROLE[r.role] && (
                <span className="shrink-0 rounded border border-line px-1.5 py-0.5 text-xs text-muted">
                  {RESEARCH_ROLE[r.role]}
                </span>
              )}
            </div>
            {r.objective && <p className="mt-0.5 line-clamp-3 leading-6 text-muted" title={r.objective}>{r.objective}</p>}
            <p className="mt-0.5 text-xs text-muted">
              제{r.age}대{r.topic ? ` · ${r.topic}` : ""}{r.member_cnt ? ` · ${r.member_cnt}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const ASSET_KIND: Record<string, string> = {
  정기: "정기 변동신고", 최초: "최초 등록", 재등록: "재등록", 퇴직: "퇴직 신고",
};

/** 재산 종류 → 구성 막대의 네 묶음. 공보는 열다섯 가지로 나누는데 색을 열다섯 개 쓸 수는
 *  없다(검증된 색은 이웃 기준 네 개까지). 채무는 자산이 아니라 따로 적는다. */
const ASSET_GROUP: Record<string, string> = {
  토지: "부동산", 건물: "부동산",
  예금: "예금·현금", 현금: "예금·현금",
  "정치자금법에 따른 정치자금의 수입 및 지출을 위한 예금계좌의 예금": "예금·현금",
  증권: "증권", 가상자산: "증권", "합명·합자·유한회사 출자지분": "증권",
};
const GROUPS = [
  { key: "부동산", color: "var(--viz-1)" },
  { key: "예금·현금", color: "var(--viz-2)" },
  { key: "증권", color: "var(--viz-3)" },
  { key: "기타", color: "var(--viz-4)" },
];


/** 국회공보 재산공개.
 *
 *  위에서부터: 연도별 순재산 막대 → 최근 신고의 구성 → 신고별 목록(증감·고지거부·원문).
 *  금액은 '순재산' 이다 — 공보의 총계가 이미 채무를 뺀 값이라 음수도 나온다(실측: 2026년 공개
 *  기준 22대 현직 285명 중 2명). 음수는 기준선 아래로 빨갛게 그린다. */
type AssetPeerStat = { peer: string; n: number; mean_k: number; median_k: number };

/** 비교 집단 이름. 'pdf_id' 꼴은 국회공보 한 호의 의원, '관보:2026:정기:구시군의장' 꼴은
 *  그해 관보 정기공개의 같은 직위 전원이다. */
function peerLabel(peer: string | null) {
  const office = peer?.startsWith("관보:") ? peer.split(":")[3] : null;
  return office === "구시군의장" ? "시장·군수·구청장" : office ?? "의원";
}

function AssetSection({ rows, stats }: {
  rows: AssetReport[];
  stats: Map<string, AssetPeerStat>;
}) {
  const latest = rows[0];
  const chrono = [...rows].reverse();
  const byGroup = new Map<string, number>();
  let debt = 0;
  for (const [k, v] of Object.entries(latest.breakdown ?? {})) {
    if (k === "채무") debt += v;
    else byGroup.set(ASSET_GROUP[k] ?? "기타", (byGroup.get(ASSET_GROUP[k] ?? "기타") ?? 0) + v);
  }
  const gross = [...byGroup.values()].reduce((a, v) => a + v, 0);
  const sources = new Set(rows.map((r) => r.source));
  const who = [
    sources.has("국회공보") && "국회공직자윤리위원회가 국회공보로",
    sources.has("관보") && "정부공직자윤리위원회가 관보로",
  ].filter(Boolean).join(", ");
  const latestStat = latest.peer ? stats.get(latest.peer) : undefined;
  return (
    <Section id="asset" title="재산 공개" count={rows.length}>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        {who} 공개한 신고액입니다. 본인·배우자·직계존비속의
        재산에서 채무를 뺀 값이고, 고지를 거부한 가족의 재산은 빠져 있습니다. 신고한 가액이라
        시세와 다를 수 있습니다.
      </p>
      <div className="space-y-4 border-b border-line px-4 py-3">
        {chrono.length > 1 && (
          <div>
            <h3 className="text-xs font-semibold text-muted">순재산 추이 · 같은 때 공개된 같은 직위와 비교</h3>
            <Columns
              format={eok}
              peer={(() => {
                // 국회의원이었다가 단체장이 된 사람은 막대마다 비교 집단이 다르다. 범례는 하나라서
                // 그때는 '같은 직위' 로 쓰고, 막대마다 무엇과 비교했는지는 title 에 적는다.
                const labels = new Set(chrono.flatMap((r) => (r.peer && stats.has(r.peer) ? [peerLabel(r.peer)] : [])));
                return labels.size === 1 ? [...labels][0] : "같은 직위";
              })()}
              points={chrono.map((r) => {
                const st = r.peer ? stats.get(r.peer) : undefined;
                const when = `${r.notice_date.slice(0, 7).replace("-", ".")} ${ASSET_KIND[r.kind] ?? r.kind}`;
                return {
                  key: String(r.pdf_id),
                  label: r.notice_date.slice(2, 7).replace("-", "."),
                  value: r.total_now_k,
                  median: st?.median_k,
                  mean: st?.mean_k,
                  tip: st
                    ? `${when} · 이 사람 ${wonK(r.total_now_k)} · ${peerLabel(r.peer)} ${st.n}명 중간값 ${wonK(st.median_k)} · 평균 ${wonK(st.mean_k)}`
                    : `${when} · ${wonK(r.total_now_k)}`,
                };
              })}
            />
            {latestStat && (
              <p className="mt-2 text-xs leading-relaxed text-muted">
                {latest.notice_date.slice(0, 4)}년 공개 {peerLabel(latest.peer)} {latestStat.n}명의 중간값은{" "}
                <b className="text-foreground">{wonK(latestStat.median_k)}</b>, 평균은{" "}
                <b className="text-foreground">{wonK(latestStat.mean_k)}</b>입니다. 재산이 아주 많은 몇 명이
                평균을 끌어올려 둘이 크게 다르므로, 보통과 견주려면 중간값을 보세요.
                {latest.source === "국회공보"
                  ? " 총선 뒤 신규등록 공보는 새로 들어온 의원끼리 비교합니다."
                  : " 관보는 3월 정기공개만 비교하고, 달마다 나오는 신규·퇴직 공개는 비교하지 않습니다."}
              </p>
            )}
          </div>
        )}
        {gross > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-semibold text-muted">
              {latest.notice_date.slice(0, 4)}년 신고 구성 · 자산 {wonK(gross)}
            </h3>
            <StackBar
              ariaLabel="최근 신고 재산 구성"
              format={wonK}
              parts={GROUPS.map((g) => ({ key: g.key, label: g.key, value: byGroup.get(g.key) ?? 0, color: g.color }))
                .filter((p) => p.value > 0)}
            />
            <p className="mt-1.5 text-xs text-muted">
              채무 <b className="font-semibold text-foreground">{wonK(debt)}</b>
              {" "}→ 순재산 <b className="font-semibold text-foreground">{wonK(latest.total_now_k)}</b>
            </p>
          </div>
        )}
      </div>
      <MoreDetails label={`신고 ${rows.length}건 상세 보기 (증감·고지거부·원문)`}>
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const diff = r.total_prev_k == null ? null : r.total_now_k - r.total_prev_k;
          return (
            <li key={`${r.pdf_id}`} className="px-4 py-2 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 text-xs text-muted">
                  {r.notice_date.slice(0, 7).replace("-", ".")} · {ASSET_KIND[r.kind] ?? r.kind}
                </span>
                <span className={`font-semibold ${r.total_now_k < 0 ? "text-red-700 dark:text-red-400" : ""}`}>
                  {wonK(r.total_now_k)}
                </span>
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                {diff != null && (
                  <span>
                    직전 신고보다 {diff >= 0 ? "+" : "-"}{wonK(Math.abs(diff))}
                  </span>
                )}
                {!!r.refused?.length && <span>고지거부 {r.refused.join(", ")}</span>}
                {r.source_url && (
                  <a href={r.source_url} target="_blank" rel="noopener noreferrer"
                     className="underline underline-offset-2 hover:text-foreground">
                    {r.issue ?? r.source}{r.page ? ` · PDF ${r.page}쪽` : ""}
                  </a>
                )}
              </p>
            </li>
          );
        })}
      </ul>
      </MoreDetails>
    </Section>
  );
}

/** 구획 안의 세부 목록을 접어 둔다. 요약(그래프·분포)은 늘 보이고, 한 건 한 건은 눌러야
 *  펼쳐진다 — 공약 수십 건·재산 신고 여러 해가 늘 펼쳐져 있으면 그 아래 구획까지 한참
 *  내려가야 했다. 스크립트 없는 details 라 검색 엔진·화면낭독기도 내용을 읽는다.
 *  누르는 줄 전체가 44px 이상이다. */
function MoreDetails({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    // 이름 붙은 그룹(group/more)이다. 그냥 group 이면 안쪽 공약 한 건의 접기(Fold, 역시
    // group-open)가 바깥이 열리는 순간 전부 '접기' 로 바뀌었다 — group-open 은 열린 조상
    // 아무거나에 반응한다(실측).
    <details className="group/more border-t border-line">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 text-sm font-medium marker:content-none hover:bg-background/40 [&::-webkit-details-marker]:hidden">
        <span>{label}</span>
        <span className="shrink-0 text-xs font-normal text-muted">
          <span className="group-open/more:hidden">펼치기 ▾</span>
          <span className="hidden group-open/more:inline">접기 ▴</span>
        </span>
      </summary>
      <div className="border-t border-line">{children}</div>
    </details>
  );
}

/** 요약 타일. href 가 있으면 타일 전체가 그 구획으로 가는 링크다 — 숫자를 보고 '왜?'
 *  를 묻는 사람이 바로 근거로 내려갈 수 있어야 한다. 누르는 자리가 타일 전체라 손가락으로도
 *  맞힌다. 값은 숫자('65')도 글자('15.9억')도 된다. */
function Stat({ label, value, unit = "", sub, href }:
  { label: string; value: number | string | null; unit?: string; sub?: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold">
        {value === null ? (
          <span className="text-base font-normal text-muted">미집계</span>
        ) : (
          <>
            {value}
            {unit && <span className="ml-0.5 text-sm font-normal text-muted">{unit}</span>}
          </>
        )}
      </p>
      {sub && <p className="mt-0.5 text-xs leading-snug text-muted">{sub}</p>}
    </>
  );
  const box = "block rounded-lg border border-line bg-card p-3";
  return href ? (
    <a href={href} className={`${box} transition hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2`}>
      {body}
    </a>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** fold 를 주면 접을 수 있게 된다. 다만 **기본값은 펼침**이다 — 접어 두면 아래에
 *  뭐가 있는지 모른 채 지나친다. 길어서 접고 싶은 사람은 제목줄을 누르면 된다.
 *  제목줄 전체가 누르는 자리다.
 *  details/summary 라 스크립트가 필요 없고, 검색엔진은 접힌 내용도 읽는다. */
function Section({
  title, count, children, fold, id,
}: { title: string; count: number; children: React.ReactNode; fold?: boolean; id?: string }) {
  const head = (
    <>
      {title} <span className="font-normal text-muted">{count}</span>
    </>
  );
  if (!fold) {
    return (
      <section id={id} className="scroll-mt-14 overflow-hidden rounded-lg border border-line bg-card">
        <h2 className="border-b border-line px-4 py-3 text-base font-semibold">{head}</h2>
        {children}
      </section>
    );
  }
  return (
    <details id={id} open className="group scroll-mt-14 overflow-hidden rounded-lg border border-line bg-card">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-base font-semibold marker:content-none hover:bg-background/40 group-open:border-b group-open:border-line [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{head}</span>
        <span className="ml-auto shrink-0 text-xs font-normal text-muted group-open:hidden">펼치기</span>
        <span className="ml-auto hidden shrink-0 text-xs font-normal text-muted group-open:inline">접기</span>
      </summary>
      {children}
    </details>
  );
}

/** 카드 한 장을 접는다. 열 것이 없으면 그냥 감싸기만 한다.
 *
 *  summary 가 카드 본문을 통째로 감싸므로 어디를 눌러도 열린다. 예전에는 '공약 원문
 *  보기' 라는 11px 글씨만 누를 수 있어 손가락으로는 맞히기 어려웠다.
 *
 *  summary 안에 <p>·<ul> 같은 블록 태그를 넣으면 브라우저가 summary 를 닫아버려
 *  레이아웃이 깨진다. 그래서 접히는 머리 부분은 span + block 클래스로만 쓴다. */
function Fold({
  open: canOpen, hint, head, children,
}: { open: boolean; hint: string; head: React.ReactNode; children: React.ReactNode }) {
  if (!canOpen) return <>{head}</>;
  return (
    // group/fold: 자기 상태에만 반응하게 이름을 붙인다. 그냥 group 이면 바깥의 열린 구획
    // (지난 임기 공약의 Section, 목록 접기)에 반응해 닫힌 항목이 '접기' 로 보였다.
    <details className="group/fold">
      <summary className="flex cursor-pointer items-start marker:content-none hover:bg-background/40 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{head}</span>
        <span className="shrink-0 py-2 pr-3 text-xs text-muted group-open/fold:hidden">+{hint}</span>
        <span className="hidden shrink-0 py-2 pr-3 text-xs text-muted group-open/fold:inline">접기</span>
      </summary>
      {children}
    </details>
  );
}

/** 발주 목록 쪽 넘김. 법안 목록의 쪽 넘김과 모양을 맞춘다. */
function BidPager({
  total, year, page, keep,
}: { total: number; year: string; page: number; keep: Record<string, string> }) {
  const last = Math.max(1, Math.ceil(total / DISTRICT_BID_PAGE));
  if (last <= 1) return null;
  const to = (n: number) => {
    const q = new URLSearchParams({ ...keep, bidYear: year, bidPage: String(n) });
    for (const [k, v] of [...q]) if (!v || v === "1") q.delete(k);
    const qs = q.toString();
    return qs ? `?${qs}#bid` : "#bid";
  };
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs">
      {page > 1 ? (
        <Link href={to(page - 1)} className="text-muted hover:text-foreground">← 이전</Link>
      ) : <span />}
      <span className="text-muted">
        {page} / {last} · 금액 큰 순
      </span>
      {page < last ? (
        <Link href={to(page + 1)} className="text-muted hover:text-foreground">다음 →</Link>
      ) : <span />}
    </div>
  );
}

/** 공약 상태 색. 흰 글자가 4.5:1 을 넘는 단계로 골랐다 — 예전 판단불가(stone-300)는
 *  흰 글자 대비가 1.5:1, 진행(amber-500)은 2:1 이었다. 판단불가는 짙은 글자를 쓴다.
 *  분포 막대(PledgeStatusBar)도 같은 색이라 배지와 막대가 같은 말을 한다. */
const STATUS_FILL: Record<string, string> = {
  완료: "#15803d", 진행: "#b45309", 미착수: "#78716c", 판단불가: "var(--viz-peer)",
  // 판정 행이 없는 공약. 판단불가는 '판정했는데 근거가 모자란다' 라서 섞으면 안 된다.
  미판정: "#d6d3d1",
};

/** 한 선거 공약의 상태 분포. 목록을 다 내려 보지 않아도 몇 건이 어디쯤인지 보인다. */
function PledgeStatusBar({ statuses }: { statuses: string[] }) {
  const order = ["완료", "진행", "미착수", "판단불가", "미판정"];
  const count = (k: string) => statuses.filter((x) => x === k).length;
  return (
    <div className="border-b border-line px-4 py-3">
      <StackBar
        ariaLabel="공약 이행 상태 분포"
        unit="건"
        parts={order.map((k) => ({ key: k, label: k, value: count(k), color: STATUS_FILL[k] }))}
      />
    </div>
  );
}

function StatusBadge({ status, auto }: { status?: string; auto?: boolean }) {
  const color =
    STATUS_BG[status ?? "판단불가"] ?? STATUS_BG.판단불가;
  return (
    <span className="shrink-0">
      <span className={`inline-block rounded px-1.5 py-0.5 text-xs ${color}`}>
        {status ?? "판단불가"}
      </span>
      {auto && <span className="ml-1 text-[11px] text-muted">자동</span>}
    </span>
  );
}

function BillList({
  bills, total, param, pageParam, filter, year, years, page, keep,
}: {
  bills: Bill[]; total: number;
  param: string; pageParam: string; filter: string; page: number;
  year: string; years: string[];
  keep: Record<string, string>;
}) {
  const yearParam = `${param}Year`;
  // 필터를 바꾸면 그 목록의 쪽 번호만 1로 되돌리고, 다른 목록의 상태는 유지한다.
  const link = (next: Record<string, string>) => {
    const q = new URLSearchParams({
      ...keep, [param]: filter, [yearParam]: year, [pageParam]: String(page), ...next,
    });
    for (const [k, v] of [...q]) if (!v || v === "1") q.delete(k);
    const qs = q.toString();
    return qs ? `?${qs}#${param}` : `#${param}`;
  };
  const last = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div id={param}>
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-2">
        {BILL_FILTERS.map((f) => (
          <Link
            key={f.key}
            href={link({ [param]: f.key, [pageParam]: "1" })}
            className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs ${
              filter === f.key ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            {/* 칩이 곧 범례다. 목록의 배지와 같은 색을 여기 점으로 보여 준다. */}
            {f.tone && (
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full ${
                  f.tone === "passed" ? "bg-green-600"
                    : f.tone === "pending" ? "bg-amber-500" : "bg-stone-400"
                }`}
              />
            )}
            {f.label}
          </Link>
        ))}
        <span className="ml-auto text-xs text-muted">{total.toLocaleString()}건</span>
      </div>

      {/* '폐기·기타' 의 대부분은 대안반영폐기다. 국회 기록이 '폐기' 라 목록에서는
          그대로 회색으로 두되, 그게 실패를 뜻하지 않는다는 건 적어 둬야 한다 —
          위원회가 내용을 대안에 담고 원안을 정리한 것이고, 국회에서 법안이 법이
          되는 가장 흔한 길이다. */}
      {filter === "dropped" && (
        <p className="border-b border-line bg-background/40 px-4 py-2 text-xs text-muted">
          <b className="text-foreground">&lsquo;대안반영폐기&rsquo;는 실패가 아닙니다.</b>{" "}
          위원회가 비슷한 법안들을 묶어 위원장 대안 하나로 만들면서 원안을 정리한
          것으로, 내용은 대안에 살아 있습니다. 국회에서 법안이 법이 되는 가장 흔한
          길입니다.{" "}
          <Link href="/rules" className="underline underline-offset-2">판정 기준</Link>
        </p>
      )}

      {/* 연도는 처리 상태와 따로 걸린다. 한 줄에 같이 늘어놓으면 '가결' 과 '2025' 가
          같은 갈래로 보여 둘 중 하나만 고르는 줄 안다. */}
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-2">
        <span className="mr-1 text-xs text-muted">발의 연도</span>
        {[{ key: "", label: "전체" }, ...years.map((y) => ({ key: y, label: `${y}년` }))].map((y) => (
          <Link
            key={y.key}
            href={link({ [yearParam]: y.key, [pageParam]: "1" })}
            className={`rounded px-2 py-1 text-xs ${
              year === y.key ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            {y.label}
          </Link>
        ))}
      </div>

      {!bills.length ? (
        <p className="px-4 py-3 text-sm text-muted">해당하는 법안이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-line">
          {bills.map((b) => (
            <li
              key={b.bill_id}
              className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm"
            >
              {/* ?from= 을 달지 않는다. 의원 수만큼 CDN 캐시 키가 갈리고 robots.txt 가 그 주소를 막아
                  크롤러가 법안에 닿지 못했다. 돌아가기는 브라우저 뒤로가기로 충분하다. */}
              <Link
                href={`/bill/${b.bill_id}`}
                className="min-w-0 truncate hover:underline"
              >
                {b.name}
              </Link>
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                {b.proposed_at}
                <span
                  className={`rounded border px-1.5 py-0.5 text-xs ${BILL_TONE[billTone(b.proc_result)]}`}
                >
                  {b.proc_result ?? "계류"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {last > 1 && (
        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs">
          {page > 1 ? (
            <Link href={link({ [pageParam]: String(page - 1) })} className="text-muted hover:underline">
              ← 이전
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted">
            {page} / {last}
          </span>
          {page < last ? (
            <Link href={link({ [pageParam]: String(page + 1) })} className="text-muted hover:underline">
              다음 →
            </Link>
          ) : (
            <span />
          )}
        </div>
      )}
    </div>
  );
}
