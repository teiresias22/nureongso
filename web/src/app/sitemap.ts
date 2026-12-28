import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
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
  // 색인 범위(2026-12-28 결정, lib/site.ts): 홈·주간 이슈·의원 쪽만 낸다.
  // 법안·공약·지역 허브·통계 등은 noindex 라 사이트맵에도 싣지 않는다 —
  // 사이트맵에 있는데 noindex 인 주소가 있으면 크롤링 예산만 쓴다.
  const members = await all<{ code: string; updated_at: string | null }>(
    "member", "code, updated_at", "code", ["is_incumbent", true],
  );

  // 주간 이슈는 원본이 여기 있는 고유 콘텐츠다. 사이트맵에 없으면 내부 링크로만 발견돼
  // 색인이 늦어진다. 발행된 호만 나온다. 못 읽으면 이번 사이트맵에서만 뺀다.
  const issues = await listIssues({ daily: true }).catch(() => []);

  return [
    { url: SITE, lastModified: now, priority: 1 },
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
    ...members.map((m) => ({
      url: `${SITE}/m/${m.code}`,
      lastModified: m.updated_at ? new Date(m.updated_at) : now,
      priority: 0.8,
    })),
  ];
}
