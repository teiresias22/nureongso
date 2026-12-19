import { listIssues } from "@/lib/issue";
import { SITE } from "@/lib/site";

// 주간 이슈 목록과 같은 5분 캐시. 읽기가 캐시 태그 issues 에 묶여 있어 새 호가 올라가면 바로 다시 그린다.
export const revalidate = 300; // lib/issue.ts ISSUE_REVALIDATE 와 같게(세그먼트 설정은 정적 값이어야 한다)

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 2026-12-12 → 그날 한국 시각 0시의 RFC 822 날짜 */
const rfc822 = (d: string) => new Date(`${d}T00:00:00+09:00`).toUTCString();

/** 주간 이슈 RSS. 네이버 서치어드바이저·구독기가 새 호를 사이트맵(하루 캐시)보다 빨리 알아채게 한다.
 *  본문은 싣지 않고 요약과 주소만 — 정정이 생기면 원문 쪽만 고치면 되게. */
export async function GET() {
  const issues = await listIssues();
  const self = `${SITE}/issue/rss.xml`;
  const items = issues
    .map((i) => {
      const url = `${SITE}/issue/${i.slug}`;
      return `    <item>
      <title>${esc(i.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${rfc822(i.date)}</pubDate>
      <description>${esc(i.summary || i.period || i.title)}</description>
    </item>`;
    })
    .join("\n");

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>누렁소검은소 — 주간 이슈</title>
    <link>${SITE}/issue</link>
    <atom:link href="${self}" rel="self" type="application/rss+xml"/>
    <description>한 주의 정치 이슈 하나를 쟁점·확인된 사실·각 입장의 말·아직 모르는 것으로 나눠 정리합니다.</description>
    <language>ko</language>
${issues[0] ? `    <lastBuildDate>${rfc822(issues[0].date)}</lastBuildDate>\n` : ""}${items}
  </channel>
</rss>
`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
