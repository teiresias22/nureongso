import { createClient } from "@supabase/supabase-js";

import { isSlug, parseBody, type Block, type Meta } from "./issue-md";

/** 주간 이슈. DB 의 weekly_issue 표 한 줄이 한 호다(supabase/weekly_issue.sql).
 *  원고는 저장소의 issues/*.md 이고, master 에 push 하면 issues.yml 워크플로가 표에 올린다 —
 *  사이트를 다시 배포하지 않아도 새 호·정정이 나온다(쓰는 법은 issues/README.md).
 *
 *  읽기는 데이터 캐시에 5분 머문다. 표가 바뀌면 DB 트리거가 Vercel 캐시 태그 ISSUE_TAG 를 바로 무효화한다
 *  (issues/README.md '바로 반영하기'). 공개 키라 발행된 호(status = 'published')만 보인다(RLS). */
export const ISSUE_TAG = "issues";

/** 데이터 캐시 시간(초)별 클라이언트. 페이지의 다시 그리기 주기는 그 안의 가장 짧은 fetch 를 따르므로,
 *  무거운 사이트맵(하루)이 이슈 쪽(5분)에 끌려 자주 다시 만들어지지 않게 나눈다. */
const client = (revalidate: number) =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, next: { revalidate, tags: [ISSUE_TAG] } }),
    },
  });
export const ISSUE_REVALIDATE = 300;
const issueDb = client(ISSUE_REVALIDATE);
const dailyDb = client(86400);

export type IssueMeta = Meta & { slug: string };
export type Issue = IssueMeta & { blocks: Block[] };

type Row = { slug: string; title: string; issue_date: string; period: string; summary: string; body?: string };

const META_COLS = "slug,title,issue_date,period,summary";
const meta = (r: Row): IssueMeta => ({
  slug: r.slug, title: r.title, date: r.issue_date, period: r.period, summary: r.summary, draft: false,
});

/** 최신 호부터. 날짜가 같으면 주소 역순. 읽기에 실패하면 던진다 — 빈 목록을 캐시해 두지 않게.
 *  daily: 하루 캐시로 읽는다(사이트맵). */
export async function listIssues({ daily = false } = {}): Promise<IssueMeta[]> {
  const { data, error } = await (daily ? dailyDb : issueDb)
    .from("weekly_issue")
    .select(META_COLS)
    .eq("status", "published")
    .order("issue_date", { ascending: false })
    .order("slug", { ascending: false });
  if (error) throw new Error(`weekly_issue: ${error.message}`);
  return (data as unknown as Row[]).map(meta);
}

/** 홈 한 줄용. 실패하면 줄을 그리지 않는다(홈 전체를 깨지 않는다). */
export async function latestIssue(): Promise<IssueMeta | null> {
  try {
    return (await listIssues())[0] ?? null;
  } catch {
    return null;
  }
}

/** 없는 호면 null. 읽기 실패는 던진다 — 없는 호(404)로 캐시되지 않게. */
export async function getIssue(slug: string): Promise<Issue | null> {
  if (!isSlug(slug)) return null;
  const { data, error } = await issueDb
    .from("weekly_issue")
    .select(`${META_COLS},body`)
    .eq("status", "published")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`weekly_issue: ${error.message}`);
  if (!data) return null;
  const r = data as unknown as Row;
  return { ...meta(r), blocks: parseBody(r.body ?? "") };
}

/** 2026-12-12 → 2026년 12월 12일 */
export const issueDate = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${y}년 ${m}월 ${day}일`;
};
