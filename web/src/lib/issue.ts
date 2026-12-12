import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { isSlug, parseBody, splitFront, type Block, type Meta } from "./issue-md";

/** 주간 이슈. web/content/issues/*.md 파일 하나가 한 호다(쓰는 법은 그 폴더의 README.md).
 *  코드를 고치지 않고 파일만 더하면 홈페이지 '이번 주 이슈' 와 /issue 에 나온다.
 *  파일은 next.config.ts 의 outputFileTracingIncludes 로 함수에 같이 실린다(홈은 요청마다 그려진다). */
const DIR = path.join(process.cwd(), "content", "issues");

/** draft: true 인 호는 미리보기 배포·로컬에서만 보인다. 실제 사이트(VERCEL_ENV=production)에는 안 나온다. */
const showDrafts = () => process.env.VERCEL_ENV !== "production";

export type IssueMeta = Meta & { slug: string };
export type Issue = IssueMeta & { blocks: Block[] };

function read(slug: string): (Meta & { body: string }) | null {
  try {
    const p = splitFront(readFileSync(path.join(DIR, `${slug}.md`), "utf8"));
    return p ? { ...p.meta, body: p.body } : null;
  } catch {
    return null;
  }
}

/** 최신 호부터. 날짜가 같으면 파일 이름 역순. */
export function listIssues(): IssueMeta[] {
  let names: string[] = [];
  try {
    names = readdirSync(DIR);
  } catch {
    return [];
  }
  const out: IssueMeta[] = [];
  for (const name of names) {
    const slug = name.endsWith(".md") ? name.slice(0, -3) : "";
    if (!isSlug(slug)) continue;
    const r = read(slug);
    if (!r || (r.draft && !showDrafts())) continue;
    out.push({ title: r.title, date: r.date, period: r.period, summary: r.summary, draft: r.draft, slug });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.slug.localeCompare(a.slug));
}

export const latestIssue = (): IssueMeta | null => listIssues()[0] ?? null;

export function getIssue(slug: string): Issue | null {
  if (!isSlug(slug)) return null;
  const r = read(slug);
  if (!r || (r.draft && !showDrafts())) return null;
  const { body, ...meta } = r;
  return { ...meta, slug, blocks: parseBody(body) };
}

/** 2026-12-12 → 2026년 12월 12일 */
export const issueDate = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${y}년 ${m}월 ${day}일`;
};
