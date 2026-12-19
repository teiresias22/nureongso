import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Link from "@/lib/link";
import { getIssue, issueDate } from "@/lib/issue";
import { ldJson, pageOg, SITE } from "@/lib/site";

import { LetterForm } from "../LetterForm";
import { Markdown } from "../Markdown";

type P = { params: Promise<{ slug: string }> };

// 호는 DB(weekly_issue)에서 읽는다. 처음 열릴 때 그려 두고 5분마다(표가 바뀌어 캐시 태그가 무효화되면 바로) 다시 그린다.
// 빌드 때 미리 그리지 않는다 — 새 호가 배포 없이 생기므로 목록을 빌드에 묶지 않는다.
export const revalidate = 300; // lib/issue.ts ISSUE_REVALIDATE 와 같게(세그먼트 설정은 정적 값이어야 한다)
export const generateStaticParams = async () => [];

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const i = await getIssue((await params).slug);
  if (!i) return {};
  const url = `/issue/${i.slug}`;
  return {
    title: i.title,
    description: i.summary,
    alternates: { canonical: url },
    // 미리보기 전용(draft) 호는 검색에 싣지 않는다. 실제 사이트에는 아예 안 뜬다.
    ...(i.draft && { robots: { index: false, follow: false } }),
    ...pageOg(`누렁소검은소 주간 이슈 — ${i.title}`, i.summary, url,
      { type: "article", publishedTime: i.date }),
  };
}

export default async function IssuePage({ params }: P) {
  const i = await getIssue((await params).slug);
  if (!i) notFound();
  return (
    <div className="space-y-8">
      {/* 주간 이슈는 이 사이트가 직접 쓴 글이라 Article 로 알린다. 발행일과 발행 주체가
          구조화돼 있어야 검색·인용 쪽이 글의 출처와 나이를 안다. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: ldJson({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: i.title,
            description: i.summary || undefined,
            datePublished: i.date,
            inLanguage: "ko",
            mainEntityOfPage: `${SITE}/issue/${i.slug}`,
            author: { "@type": "Organization", name: "누렁소검은소", url: SITE },
            publisher: {
              "@type": "Organization",
              name: "누렁소검은소",
              url: SITE,
              logo: `${SITE}/icon.png`,
            },
            isPartOf: { "@type": "WebSite", name: "누렁소검은소", url: SITE },
          }),
        }}
      />
      <article className="space-y-5">
        <header className="space-y-1.5 border-b border-line pb-4">
          <p className="text-xs text-muted">
            <Link href="/issue" className="underline underline-offset-2">주간 이슈</Link>
            {" · "}
            {i.period ? `${i.period} · ` : ""}
            {issueDate(i.date)} 발행
            {i.draft && <span className="ml-2 rounded border border-line px-1.5">미리보기 전용</span>}
          </p>
          <h1 className="text-2xl font-bold">{i.title}</h1>
          {i.summary && <p className="text-sm text-muted">{i.summary}</p>}
        </header>
        <Markdown blocks={i.blocks} />
      </article>
      <section className="rounded-lg border border-line bg-card p-5">
        <LetterForm id="letter-issue" />
      </section>
    </div>
  );
}
