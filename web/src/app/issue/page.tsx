import Link from "@/lib/link";

import { issueDate, listIssues } from "@/lib/issue";
import { INDEX_ROBOTS, pageOg } from "@/lib/site";

import { LetterForm } from "./LetterForm";

const TITLE = "주간 이슈";
const DESC = "한 주의 정치 이슈 하나를 쟁점·확인된 사실·각 입장의 말·아직 모르는 것으로 나눠 정리합니다.";

export const metadata = {
  title: TITLE,
  // 페이지가 alternates 를 적으면 레이아웃 것을 통째로 갈아 끼우므로 피드 주소도 여기 다시 적는다.
  alternates: {
    canonical: "/issue",
    types: { "application/rss+xml": [{ url: "/issue/rss.xml", title: `누렁소검은소 — ${TITLE}` }] },
  },
  description: DESC,
  robots: INDEX_ROBOTS,
  ...pageOg(`누렁소검은소 — ${TITLE}`, DESC, "/issue"),
};

// 목록은 DB(weekly_issue)에서 읽는다. 5분마다(표가 바뀌어 캐시 태그가 무효화되면 바로) 다시 그린다.
export const revalidate = 300; // lib/issue.ts ISSUE_REVALIDATE 와 같게(세그먼트 설정은 정적 값이어야 한다)

export default async function IssueList() {
  const issues = await listIssues();
  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-xl font-bold">{TITLE}</h1>
        <p className="text-sm text-muted">{DESC} 특정 정당이나 후보를 지지하거나 반대하지 않습니다.</p>
      </header>

      {issues.length ? (
        <ul className="divide-y divide-line rounded-lg border border-line bg-card">
          {issues.map((i) => (
            <li key={i.slug}>
              <Link href={`/issue/${i.slug}`} className="block space-y-1 p-4 hover:bg-background">
                <p className="text-xs text-muted">
                  {i.period || issueDate(i.date)}
                  {i.draft && <span className="ml-2 rounded border border-line px-1.5">미리보기 전용</span>}
                </p>
                <p className="font-semibold">{i.title}</p>
                {i.summary && <p className="text-sm text-muted">{i.summary}</p>}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-line bg-card p-6 text-sm">첫 호를 준비하고 있습니다.</p>
      )}

      <section className="rounded-lg border border-line bg-card p-5">
        <LetterForm id="letter-list" />
      </section>
    </div>
  );
}
