import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Link from "@/lib/link";
import { getIssue, issueDate } from "@/lib/issue";
import { pageOg } from "@/lib/site";

import { LetterForm } from "../LetterForm";
import { Markdown } from "../Markdown";

type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const i = getIssue((await params).slug);
  if (!i) return {};
  const url = `/issue/${i.slug}`;
  return {
    title: i.title,
    description: i.summary,
    alternates: { canonical: url },
    // 미리보기 전용(draft) 호는 검색에 싣지 않는다. 실제 사이트에는 아예 안 뜬다.
    ...(i.draft && { robots: { index: false, follow: false } }),
    ...pageOg(`누렁소검은소 주간 이슈 — ${i.title}`, i.summary, url, { type: "article" }),
  };
}

export default async function IssuePage({ params }: P) {
  const i = getIssue((await params).slug);
  if (!i) notFound();
  return (
    <div className="space-y-8">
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
