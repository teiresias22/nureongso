import type { MetadataRoute } from "next";
import { db, myPath, regionsOf, type Area } from "@/lib/db";
import { listIssues } from "@/lib/issue";
import { SITE } from "@/lib/site";

export const revalidate = 86400;

const CAP = 1000; // PostgREST 가 한 번에 돌려주는 최대 행수

/** 1000행씩 끊어 전부 가져온다. 이 상한을 잊으면 조용히 잘린 사이트맵이 나가고,
 *  색인에서 빠진 페이지는 아무 오류도 남기지 않아 알아채기 어렵다.
 *
 *  OFFSET(range) 이 아니라 '마지막 키 다음부터'(keyset) 읽는다. OFFSET 은 뒤 페이지로 갈수록
 *  앞의 행을 다시 훑어서 법안 1.9만 건이면 20번에 걸쳐 약 20만 행을 읽었다 — 2026-09-27 Disk IO
 *  Budget 이 바닥났을 때 pg_stat_statements 디스크 읽기 1위가 이 조회였다. key 는 기본키라
 *  인덱스 순서로 바로 이어 읽는다. */
async function all<T extends Record<string, unknown>>(
  table: string, cols: string, key: string, eq?: [string, unknown],
): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (;;) {
    let q = db.from(table).select(cols);
    if (eq) q = q.eq(eq[0], eq[1]);
    if (after !== null) q = q.gt(key, after);
    const page = q.order(key).limit(CAP);
    let { data, error } = await page;
    // 빌드 때 DB 캐시가 식어 있으면 한 쪽이 anon 3초 제한(57014)에 걸려 배포가 통째로 실패했다(2026-10-29).
    // 조회 객체는 await 할 때마다 다시 보내므로 한 번만 다시 읽는다.
    if (error?.code === "57014") ({ data, error } = await page);
    // 조용히 빈 사이트맵을 내보내면 색인이 통째로 빠진다. 차라리 빌드를 세운다.
    if (error) throw error;
    const rows = (data ?? []) as unknown as T[];
    out.push(...rows);
    if (rows.length < CAP) return out;
    after = String(rows[rows.length - 1][key]);
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const [members, bills, areas, voted, evidence] = await Promise.all([
    all<{ code: string; updated_at: string | null }>(
      "member", "code, updated_at", "code", ["is_incumbent", true],
    ),
    // 법안은 '제안이유 및 주요내용' 원문이 붙은 고유 문서다. 사이트에서 가장 많은 내용이면서
    // 의원 페이지의 50건씩 페이지네이션 뒤에 숨어 있어 크롤러가 끝까지 따라오기 어렵다.
    all<{ bill_id: string; proc_dt: string | null; proposed_at: string | null; proc_result: string | null }>(
      "bill", "bill_id, proc_dt, proposed_at, proc_result", "bill_id",
    ),
    // 지역 허브(/my?sd=&wiw=). '송파구 국회의원' 같은 검색을 받는 곳이다.
    all<Area>("member_area", "member_code, office, sd_name, wiw_name", "member_code"),
    // 본회의 표결이 있는 법안과 공약 근거 법안. 둘 다 사이트맵에 남긴다.
    all<{ bill_id: string }>("plenary_bill", "bill_id", "bill_id"),
    all<{ id: number; ref_id: string }>("pledge_evidence", "id, ref_id", "id", ["kind", "bill"]),
  ]);
  const hubs = Object.entries(regionsOf(areas)).flatMap(([sd, wiws]) => [
    myPath(sd),
    ...wiws.map((w) => myPath(sd, w)),
  ]);

  // 법안 2.2만 쪽을 다 내면 크롤러가 거의 한 번씩만 열어 CDN 이 안 맞고, 한 바퀴가 Vercel 무료 CPU 의
  // 1/7 이었다(2026-10). 결과가 났거나·표결했거나·공약 근거거나·최근 180일 법안만 낸다(약 5.9천).
  // 빠진 법안도 의원 페이지 링크로 닿고 색인에서 지우지 않는다.
  const keep = new Set([...voted.map((v) => v.bill_id), ...evidence.map((e) => e.ref_id)]);
  const recent = new Date(now.getTime() - 180 * 86400e3).toISOString().slice(0, 10);
  const listed = bills.filter((b) =>
    keep.has(b.bill_id) || (b.proposed_at ?? "") >= recent ||
    (!!b.proc_result && b.proc_result !== "대안반영폐기" && b.proc_result !== "철회"));

  // 주간 이슈는 원본이 여기 있는 고유 콘텐츠다. 사이트맵에 없으면 내부 링크로만 발견돼
  // 색인이 늦어진다. 발행된 호만 나온다. 못 읽으면 이번 사이트맵에서만 뺀다.
  const issues = await listIssues({ daily: true }).catch(() => []);

  return [
    // 데이터가 매일 바뀌는 쪽만 lastModified 를 오늘로 둔다. 소개·판정 기준·개인정보처리방침은
    // 내용이 바뀔 때만 바뀌므로 날짜를 적지 않는다 — 매일 오늘로 적으면 구글이 lastmod 를 안 믿는다.
    ...["", "/my", "/stats", "/compare", "/network"].map((p) => ({
      url: `${SITE}${p}`,
      lastModified: now,
      priority: p === "" ? 1 : 0.5,
    })),
    ...["/rules", "/about", "/privacy"].map((p) => ({ url: `${SITE}${p}`, priority: 0.5 })),
    {
      url: `${SITE}/issue`,
      ...(issues[0] && { lastModified: new Date(issues[0].date) }),
      priority: 0.7,
    },
    ...issues.map((i) => ({
      url: `${SITE}/issue/${i.slug}`,
      lastModified: new Date(i.date),
      priority: 0.7,
    })),
    // Next 는 url 을 <loc> 에 이스케이프 없이 넣는다(resolve-route-data.js). 날 '&' 하나면
    // 사이트맵 XML 전체가 깨져 2만 주소가 통째로 읽히지 않는다.
    ...hubs.map((p) => ({ url: `${SITE}${p}`.replaceAll("&", "&amp;"), priority: 0.6 })),
    ...members.map((m) => ({
      url: `${SITE}/m/${m.code}`,
      lastModified: m.updated_at ? new Date(m.updated_at) : now,
      priority: 0.8,
    })),
    ...listed.map((b) => ({
      url: `${SITE}/bill/${b.bill_id}`,
      lastModified: new Date(b.proc_dt || b.proposed_at || now),
      priority: 0.3,
    })),
  ];
}
