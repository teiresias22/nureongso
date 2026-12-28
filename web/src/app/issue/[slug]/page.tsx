import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Link from "@/lib/link";
import { db, lastPart } from "@/lib/db";
import { getIssue, issueDate } from "@/lib/issue";
import type { Block, Inline } from "@/lib/issue-md";
import { peopleIn } from "@/lib/issue-people";
import { INDEX_ROBOTS, ldJson, pageOg, SITE } from "@/lib/site";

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
    // 발행된 호는 색인 유지, 미리보기 전용(draft) 호는 검색에 싣지 않는다.
    robots: i.draft ? { index: false, follow: false } : INDEX_ROBOTS,
    ...pageOg(`누렁소검은소 주간 이슈 — ${i.title}`, i.summary, url,
      { type: "article", publishedTime: i.date }),
  };
}

/** 본문 글자만 이어 붙인다(이름 찾기용). */
const plain = (blocks: Block[]): string =>
  blocks.map((b) => {
    const t = (parts: Inline[]) => parts.map((p) => p.text).join("");
    if (b.t === "list") return b.items.map((it) => `${t(it.text)}\n${plain(it.children)}`).join("\n");
    return t(b.text);
  }).join("\n");

type Person = { code: string; name: string; office: string | null; party: string | null };

/** 본문에 나온 현직. 못 읽으면 칸을 그리지 않는다(글은 그대로 나온다). 현직은 558명이라 1000행 상한 아래다. */
async function mentioned(text: string): Promise<Person[]> {
  const { data, error } = await db.from("member").select("code, name, office, party").eq("is_incumbent", true);
  if (error || !data) return [];
  return peopleIn(text, data as Person[]);
}

export default async function IssuePage({ params }: P) {
  const i = await getIssue((await params).slug);
  if (!i) notFound();
  const people = await mentioned(`${i.title}\n${i.summary}\n${plain(i.blocks)}`);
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
      {people.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">이 글에 나온 사람의 기록</h2>
          <p className="text-xs text-muted">본문에 이름이 나온 현직입니다. 공약·발의·표결·출석·재산 기록으로 이어집니다.</p>
          <ul className="flex flex-wrap gap-2">
            {people.map((p) => (
              <li key={p.code}>
                <Link href={`/m/${p.code}`} className="block rounded-md border border-line bg-card px-3 py-1.5 text-sm hover:bg-background">
                  <span className="font-semibold">{p.name}</span>
                  <span className="ml-1.5 text-muted">{[p.office ?? "국회의원", lastPart(p.party)].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="rounded-lg border border-line bg-card p-5">
        <LetterForm id="letter-issue" />
      </section>
    </div>
  );
}
