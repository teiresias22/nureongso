import type { Metadata } from "next";
import { cache } from "react";
import Link from "@/lib/link";
import { notFound } from "next/navigation";
import { dbLive as db, lastPart, partyLine, partyColor, type Bill } from "@/lib/db";
import { billListed } from "@/lib/bill-index";
import { ldJson, pageOg, SITE } from "@/lib/site";
import { StackBar, type Part } from "../../m/[code]/charts";

/** ISR 이 아니라 요청마다 그리고 Vercel CDN 이 7일 들고 있는다(`next.config.ts` headers).
 *  법안·공약 4.3만 쪽을 크롤러가 하루 9천 쪽씩 처음 열어, ISR 캐시는 읽기 92 대 쓰기 4.3K(12시간)로
 *  쓰기만 하는 저장소였고 그 쓰기가 Vercel 무료 20만 건을 4~6배 넘겼다(2026-10). ISR 캐시는
 *  배포마다 새로 시작해 하루 주기를 넘겨 잡아도 소용이 없었다. CDN 캐시는 ISR 쓰기를 쓰지 않는다. */

/** 발의자 조인 뷰. bill_sponsor.member_code 에는 외래키가 없어 PostgREST 가
 *  member 를 임베드하지 못한다. member_bill 과 같은 방식으로 뷰를 쓴다. */
type Sponsor = {
  role: "rep" | "co";
  code: string;
  name: string;
  party: string | null;
};

/** 국회 원문 첫 줄이 제목('제안이유 및 주요내용')을 되풀이한다. 그 줄만 뗀다. 나머지는 원문 그대로. */
const stripHead = (s: string) => s.replace(/^\s*제안이유\s*및\s*주요내용\s*/, "").trim();

/** 대안·반영 법안 목록에 쓰는 줄. */
type BillRef = Pick<Bill, "bill_id" | "bill_no" | "name" | "proposer" | "proc_result">;
const REF_COLS = "bill_id, bill_no, name, proposer, proc_result";
// 화면·메타데이터가 쓰는 칸만. `select *` 는 created_at·updated_at 같은 안 쓰는 칸까지 실었다.
const BILL_COLS = "bill_id, bill_no, name, committee, proposed_at, proc_result, proc_dt, proposer, detail_link, summary, alt_bill_id";
// 메타데이터와 본문이 같은 행을 읽는다. 한 번만. supabase 조회는 await 할 때마다 다시 보내므로 안에서 await 한다.
const getBill = cache(async (id: string) => await db.from("bill").select(BILL_COLS).eq("bill_id", id).maybeSingle());

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
): Promise<Metadata> {
  const { id } = await params;
  const [{ data }, voted, evidence] = await Promise.all([
    getBill(id),
    // 사이트맵과 같은 규칙으로 검색에 낼지 가른다(lib/bill-index.ts). 행은 받지 않고 있는지만 센다.
    db.from("plenary_bill").select("bill_id", { count: "exact", head: true }).eq("bill_id", id),
    db.from("pledge_evidence").select("id", { count: "exact", head: true }).eq("kind", "bill").eq("ref_id", id),
  ]);
  if (!data) return { title: "찾을 수 없는 법안" };

  const b = data as Pick<Bill, "name" | "bill_no" | "proc_result" | "proposed_at"> & { summary: string | null };
  // 세는 조회가 실패하면 검색에 남긴다 — 일시 오류로 noindex 가 CDN 에 7일 박히지 않게.
  const listed = voted.error || evidence.error ||
    billListed(b, { voted: (voted.count ?? 0) > 0, evidence: (evidence.count ?? 0) > 0 });
  // 국회가 준 제안이유 원문을 그대로 줄인다. 새로 요약하지 않는다.
  const description = b.summary
    ? stripHead(b.summary).replace(/\s+/g, " ").slice(0, 160)
    : `${[b.bill_no && `의안번호 ${b.bill_no}`, b.proc_result ?? "계류 중"].filter(Boolean).join(" · ")}. 발의자와 처리 결과를 봅니다.`;
  // '형법 일부개정법률안' 같은 이름이 수백 건씩 겹친다. 의안번호로 제목을 가른다.
  const title = b.bill_no ? `${b.name} (의안 ${b.bill_no})` : b.name;
  return {
    title,
    description,
    // 예전 링크의 ?from= 같은 검색어가 붙어 와도 한 주소로 모은다.
    alternates: { canonical: `/bill/${id}` },
    ...(!listed && { robots: { index: false, follow: true } }),
    ...pageOg(title, description, `/bill/${id}`, { type: "article" }),
  };
}

export default async function BillPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [{ data: bill, error: billError }, { data: sponsors }, { data: plenary }, { data: votes }, { data: merged }] =
    await Promise.all([
      getBill(id),
      db
        .from("bill_sponsor_member")
        .select("role, code, name, party")
        .eq("bill_id", id)
        .order("role")
        .order("name"),
      db.from("plenary_bill").select("*").eq("bill_id", id).maybeSingle(),
      // 의원별 표결과 그 의원의 정당. 한 법안에 300행 남짓이라 1000행 상한 아래다.
      db.from("vote_member").select("member_code, result, name, party").eq("bill_id", id),
      // 이 법안이 위원장 대안이면 그 안에 반영된 원안들. 많아야 수십 건이다.
      db.from("bill").select(REF_COLS).eq("alt_bill_id", id).order("bill_no"),
    ]);

  // DB 오류를 '없는 법안' 404 로 내지 않는다(의원 페이지와 같은 이유).
  if (billError) throw billError;
  if (!bill) notFound();
  const b = bill as Bill & { summary: string | null };
  const absorbed = b.proc_result === "대안반영폐기";
  const alt = absorbed && b.alt_bill_id
    ? ((await db.from("bill").select(REF_COLS).eq("bill_id", b.alt_bill_id).maybeSingle()).data as BillRef | null)
    : null;
  const mergedList = (merged ?? []) as BillRef[];

  const list = (sponsors ?? []) as Sponsor[];
  const rep = list.filter((s) => s.role === "rep");
  const co = list.filter((s) => s.role === "co");
  // 위원장 대안·정부안은 발의 의원이 없다. 빈 '대표발의 0' 대신 제안자를 적는다.
  const bySponsors = list.length > 0 || !b.proposer;

  const vrows = (votes ?? []) as { member_code: string; result: string; name: string | null; party: string | null }[];
  const byParty = new Map<string, Record<string, number>>();
  for (const v of vrows) {
    // 위성정당으로 남은 사람은 모당에 넣는다(partyLine). 표결 당시엔 이미 합당해 같은 당이다.
    const party = partyLine(v.party) || "정당 정보 없음";
    const t = byParty.get(party) ?? {};
    t[v.result] = (t[v.result] ?? 0) + 1;
    byParty.set(party, t);
  }
  const partyRows = [...byParty.entries()]
    .map(([party, t]) => ({ party, t, n: Object.values(t).reduce((a, x) => a + x, 0) }))
    .sort((a, b) => b.n - a.n);
  const total = (k: string) => vrows.filter((v) => v.result === k).length;
  // 반대·기권은 이름까지 보인다. 찬성이 대부분인 법안에서 궁금한 건 '누가 반대했나' 다.
  const dissent = (k: string) =>
    vrows.filter((v) => v.result === k)
      .map((v) => ({ code: v.member_code, name: v.name, party: v.party }))
      .sort((a, c) => (a.name ?? "").localeCompare(c.name ?? "", "ko"));
  // 소속 정당 다수와 다르게 던진 표. 규칙은 member_party_line 뷰·/rules#party-line 과 같다 —
  // 불참은 표가 아니고, 그 당에서 표를 던진 사람이 3명 미만이거나 1위가 동률이면 다수가 없다.
  // 무소속은 당이 아니라 세지 않는다. 정당은 지금 소속 정당이다.
  const majority = new Map<string, string>();
  for (const { party, t } of partyRows) {
    if (party === "무소속" || party === "정당 정보 없음") continue;
    const cast = (["찬성", "반대", "기권"] as const).map((k) => [k, t[k] ?? 0] as const)
      .sort((a, c) => c[1] - a[1]);
    const n = cast.reduce((a, [, x]) => a + x, 0);
    if (n >= 3 && cast[0][1] > cast[1][1]) majority.set(party, cast[0][0]);
  }
  const offLine = vrows
    .filter((v) => v.result !== "불참")
    .map((v) => ({ code: v.member_code, result: v.result, name: v.name, party: v.party }))
    .filter((m) => {
      const line = majority.get(partyLine(m.party));
      return line && line !== m.result;
    })
    .sort((a, c) => partyLine(a.party).localeCompare(partyLine(c.party), "ko") || (a.name ?? "").localeCompare(c.name ?? "", "ko"));
  const summary = b.summary ? stripHead(b.summary) : null;

  return (
    <div className="space-y-5">
      {/* 법안은 Legislation 으로 알린다. 요약은 국회 원문이라 그대로 넘긴다. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: ldJson({
            "@context": "https://schema.org",
            "@type": "Legislation",
            name: b.name,
            legislationIdentifier: b.bill_no || undefined,
            // legislationDate 는 제정·의결일이다. 제안일은 dateCreated, 처리 상태는 따로 둔다.
            dateCreated: b.proposed_at || undefined,
            creativeWorkStatus: b.proc_result ?? "계류",
            legislationType: "법률안",
            legislationJurisdiction: "대한민국",
            inLanguage: "ko",
            abstract: summary ? summary.replace(/\s+/g, " ").slice(0, 400) : undefined,
            author: rep.map((r) => ({ "@type": "Person", name: r.name, url: `${SITE}/m/${r.code}` })),
            isBasedOn: b.detail_link || undefined,
            url: `${SITE}/bill/${id}`,
          }),
        }}
      />
      <Link href="/" className="text-xs text-muted hover:underline">
        ← 전체 목록
      </Link>

      <header className="rounded-lg border border-line bg-card p-4">
        <h1 className="text-lg font-bold">{b.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {[b.bill_no && `의안번호 ${b.bill_no}`, !bySponsors && `제안자 ${b.proposer}`, b.proposed_at && `제안 ${b.proposed_at}`, b.committee ?? "위원회 미배정"]
            .filter(Boolean).join(" · ")}
        </p>
        <p className="mt-2 text-sm">
          <span className="rounded bg-foreground px-2 py-0.5 text-xs text-background">
            {b.proc_result ?? "계류 중"}
          </span>
        </p>
        {b.detail_link && (
          <a
            href={b.detail_link}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-block text-xs text-muted underline"
          >
            의안정보시스템 원문 보기
          </a>
        )}
      </header>

      {absorbed && (
        <section className="rounded-lg border border-line bg-card p-4">
          <h2 className="text-base font-semibold">반영된 대안</h2>
          <p className="mt-1 text-sm text-muted">
            대안반영폐기는 위원회가 이 법안의 내용을 위원장 대안에 담고 원안은 따로 처리하지 않은
            것입니다. 이름은 폐기지만 내용은 대안에 남습니다.
          </p>
          {alt ? (
            <ul className="-mx-4 mt-2">
              <BillRow b={alt} />
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">
              어느 대안에 들어갔는지 찾지 못했습니다. 이름이 다른 대안에 합쳐진 경우입니다.
              {b.detail_link && (
                <>
                  {" "}
                  <a href={b.detail_link} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
                    의안정보시스템
                  </a>
                  의 &lsquo;대안정보&rsquo;에서 볼 수 있습니다.
                </>
              )}
            </p>
          )}
          <p className="mt-3 text-xs text-muted">
            국회 공개 자료에는 원안과 대안의 연결이 없어, 같은 날 처리된 같은 법률명의 위원장 대안으로
            잇습니다.{" "}
            <Link href="/rules#merged" className="underline underline-offset-2 hover:text-foreground">어떻게 잇나</Link>
          </p>
        </section>
      )}

      {mergedList.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-line bg-card">
          <h2 className="border-b border-line px-4 py-3 text-base font-semibold">
            이 대안에 반영된 법안 <span className="font-normal text-muted">{mergedList.length}</span>
          </h2>
          <ul className="divide-y divide-line">
            {mergedList.map((m) => <BillRow key={m.bill_id} b={m} />)}
          </ul>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">
            같은 날 대안반영폐기된 같은 법률명의 법안입니다. 이름이 다른 법안은 빠져 있을 수 있습니다.{" "}
            <Link href="/rules#merged" className="underline underline-offset-2 hover:text-foreground">어떻게 잇나</Link>
          </p>
        </section>
      )}

      {summary && (
        <section className="rounded-lg border border-line bg-card">
          <h2 className="border-b border-line px-4 py-3 text-base font-semibold">
            제안이유 및 주요내용
          </h2>
          {/* 국회가 제공하는 원문 그대로다. 요약하거나 고쳐 쓰지 않는다. 읽기 좋은 줄 길이로 자른다. */}
          <p className="max-w-prose whitespace-pre-wrap px-4 py-3 text-[15px] leading-7">
            {summary}
          </p>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">
            출처: 열린국회정보 「법률안 제안이유 및 주요내용」 원문
          </p>
        </section>
      )}

      {(plenary || vrows.length > 0) && (
        <section className="rounded-lg border border-line bg-card p-4">
          <h2 className="text-base font-semibold">본회의 표결 결과</h2>
          {plenary && (
            <p className="mt-1 text-sm text-muted">
              {plenary.proc_dt ? `${plenary.proc_dt} · ` : ""}국회 집계: 재석 {plenary.vote_cnt} · 찬성{" "}
              <b className="text-foreground">{plenary.yes_cnt}</b> · 반대{" "}
              <b className="text-foreground">{plenary.no_cnt}</b> · 기권{" "}
              <b className="text-foreground">{plenary.blank_cnt}</b>
            </p>
          )}
          {vrows.length > 0 ? (
            <>
              <div className="mt-3">
                <StackBar ariaLabel="본회의 표결 전체" unit="명" parts={votePartsOf((k) => total(k))} />
              </div>
              <h3 className="mt-5 text-xs font-semibold text-muted">정당별</h3>
              <ul className="mt-2 space-y-2.5">
                {partyRows.map(({ party, t, n }) => (
                  <li key={party} className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm sm:grid-cols-[9rem_1fr_9rem]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="h-3 w-1 shrink-0 rounded-full" style={{ background: partyColor(party) }} />
                      <span className="truncate">{party}</span>
                      <span className="shrink-0 text-xs text-muted">{n}</span>
                    </span>
                    <StackBar legend={false} ariaLabel={`${party} 표결`} unit="명" parts={votePartsOf((k) => t[k] ?? 0)} />
                    <span className="col-span-2 text-xs text-muted sm:col-span-1 sm:text-right">
                      {VOTE_KEYS.filter((k) => t[k]).map((k) => `${k} ${t[k]}`).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
              {(["반대", "기권"] as const).map((k) => {
                const list = dissent(k);
                if (!list.length) return null;
                return (
                  <details key={k} className="mt-4 rounded-md border border-line" open={list.length <= 30}>
                    <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                      {k}한 의원 <span className="font-normal text-muted">{list.length}명</span>
                    </summary>
                    <ul className="flex flex-wrap gap-1.5 border-t border-line p-3">
                      {list.map((m) => (
                        <li key={m.code}>
                          <Link href={`/m/${m.code}`} className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-sm hover:border-muted">
                            <span className="h-2 w-2 rounded-full" style={{ background: partyColor(m.party) }} />
                            {m.name ?? m.code}
                            <span className="text-xs text-muted">{lastPart(m.party)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
              {majority.size > 0 && (
                <details className="mt-4 rounded-md border border-line" open={offLine.length > 0 && offLine.length <= 30}>
                  <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                    소속 정당 다수와 다르게 표결한 의원{" "}
                    <span className="font-normal text-muted">{offLine.length}명</span>
                  </summary>
                  <div className="border-t border-line p-3">
                    <p className="text-xs leading-relaxed text-muted">
                      이 법안에서 각 당 다수는{" "}
                      {[...majority].map(([p, k]) => `${p} ${k}`).join(" · ")}입니다. 좋고 나쁨이 아니라
                      사실입니다.{" "}
                      <Link href="/rules#party-line" className="underline underline-offset-2 hover:text-foreground">어떻게 세나</Link>
                    </p>
                    {offLine.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {offLine.map((m) => (
                          <li key={m.code}>
                            <Link href={`/m/${m.code}`} className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-sm hover:border-muted">
                              <span className="h-2 w-2 rounded-full" style={{ background: partyColor(m.party) }} />
                              {m.name ?? m.code}
                              <span className="text-xs text-muted">{partyLine(m.party)} · {m.result}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted">모두 소속 정당 다수와 같게 표결했습니다.</p>
                    )}
                  </div>
                </details>
              )}
              <p className="mt-3 text-xs leading-relaxed text-muted">
                막대는 의원별 표결 기록 {vrows.length}명을 센 것입니다. 임기 중에 들어온 의원 등은 의원별
                기록 명부에 없어 위의 국회 집계와 조금 다를 수 있습니다. 정당은 지금 소속 정당이라 표결
                당시와 다를 수 있고, 위성정당(더불어민주연합·국민의미래) 이름으로 남은 의원은 모당에
                넣었습니다.
              </p>
            </>
          ) : plenary && (
            <p className="mt-2 text-sm text-muted">
              찬성 <b className="text-foreground">{plenary.yes_cnt}</b> · 반대{" "}
              <b className="text-foreground">{plenary.no_cnt}</b> · 기권{" "}
              <b className="text-foreground">{plenary.blank_cnt}</b>
            </p>
          )}
        </section>
      )}

      {bySponsors && (
        <>
          <Group title="대표발의" members={rep} />
          <Group title="공동발의" members={co} />
        </>
      )}
    </div>
  );
}

/** 의원 페이지 표결 막대와 같은 색·순서(검증된 네 색). */
const VOTE_KEYS = ["찬성", "반대", "기권", "불참"] as const;
const VOTE_COLOR: Record<string, string> = {
  찬성: "var(--viz-1)", 반대: "var(--viz-2)", 기권: "var(--viz-3)", 불참: "var(--viz-4)",
};
const votePartsOf = (count: (k: string) => number): Part[] =>
  VOTE_KEYS.map((k) => ({ key: k, label: k, value: count(k), color: VOTE_COLOR[k] }));

function BillRow({ b }: { b: BillRef }) {
  return (
    <li className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
      <Link href={`/bill/${b.bill_id}`} className="min-w-0 hover:underline">
        {b.name}
        {b.proposer && <span className="ml-1.5 text-xs text-muted">{b.proposer}</span>}
      </Link>
      <span className="shrink-0 text-xs text-muted">{b.proc_result ?? "계류 중"}</span>
    </li>
  );
}

function Group({ title, members }: { title: string; members: Sponsor[] }) {
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-card">
      <h2 className="border-b border-line px-4 py-3 text-base font-semibold">
        {title} <span className="font-normal text-muted">{members.length}</span>
      </h2>
      {members.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted">없습니다.</p>
      ) : (
        <ul className="flex flex-wrap gap-2 p-4">
          {members.map((m) => (
            <li key={m.code}>
              <Link
                href={`/m/${m.code}`}
                className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm hover:border-muted"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: partyColor(m.party) }}
                />
                {m.name}
                <span className="text-xs text-muted">{lastPart(m.party)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
