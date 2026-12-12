import { letterFormShown } from "@/lib/letter";
import { pageOg } from "@/lib/site";

const TITLE = "개인정보처리방침";
const DESC = "누렁소검은소가 방문 통계를 위해 처리하는 정보와 그 처리 방식을 안내합니다.";

export const metadata = {
  title: TITLE,
  alternates: { canonical: "/privacy" },
  description: DESC,
  ...pageOg(`누렁소검은소 — ${TITLE}`, DESC, "/privacy"),
};

/** 뉴스레터 구독자 메일 주소를 두는 Supabase 서버의 위치. 실제 사이트에 올리기 전에 Supabase
 *  프로젝트 설정(Region)을 보고 채운다(예: "대한민국(서울)" 또는 "미국"). 국외면 국외 이전 고지가 된다. */
const LETTER_DB_REGION = "확인 필요";

export default function PrivacyPage() {
  // 뉴스레터 구독이 열리기 전(실제 사이트에 메일 키가 없을 때)에는 그 항목을 싣지 않는다.
  const letter = letterFormShown();
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-10 leading-7">
      <h1 className="text-2xl font-bold">{TITLE}</h1>
      <p>
        누렁소검은소(이하 &lsquo;서비스&rsquo;)는 회원가입이 없고 이름·연락처 같은 개인정보를 받지 않습니다.
        다만 사이트가 얼마나 쓰이는지 알기 위해 아래와 같이 방문 통계를 수집합니다.
        {letter && " 주간 이슈 뉴스레터를 신청한 분에 한해 메일 주소를 받습니다(아래 '주간 이슈 뉴스레터')."}
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">1. 수집하는 정보와 목적</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>항목: 방문한 페이지 주소, 방문 일시, 기기·브라우저 종류, 대략적인 지역(국가·도시 수준), 유입 경로, 브라우저 쿠키에 저장되는 임의 식별자</li>
          <li>목적: 방문자 수와 많이 보는 페이지를 집계해 서비스를 개선하기 위함</li>
          <li>광고에 쓰지 않으며, 광고 개인화와 Google 신호 데이터 수집은 꺼 두었습니다.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">2. 처리 위탁 및 국외 이전</h2>
        <p>
          방문 통계는 Google LLC의 Google 애널리틱스(GA4)로 처리합니다. 수집된 정보는 Google의 서버(미국 등)로
          방문 시점에 전송·보관되며, 보관 기간은 14개월입니다. Google의 처리 방식은{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            Google 개인정보처리방침
          </a>
          을 따릅니다.
        </p>
        <p>
          일부 방문 통계는 PostHog Inc.의 PostHog로도 처리합니다. 페이지 방문 기록과 익명 식별자가 PostHog의 서버(미국)로
          전송됩니다. 처리 방식은{" "}
          <a href="https://posthog.com/privacy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            PostHog 개인정보처리방침
          </a>
          을 따릅니다.
        </p>
      </section>

      {letter && (
        <section id="letter" className="space-y-2">
          <h2 className="text-lg font-semibold">주간 이슈 뉴스레터</h2>
          <ul className="list-disc space-y-1 pl-6">
            <li>항목: 메일 주소, 신청·동의·구독 확인 시각</li>
            <li>목적: 주간 이슈 뉴스레터 발송과 구독 확인·해지 처리. 다른 용도로 쓰거나 남에게 넘기지 않습니다.</li>
            <li>
              보유 기간: 구독을 해지하면 바로 지웁니다. 확인 메일의 링크를 누르지 않은 신청은 7일 뒤 지웁니다.
              해지는 모든 메일 아래의 해지 링크로 할 수 있습니다.
            </li>
            <li>동의하지 않을 수 있으며, 이 경우 뉴스레터를 받을 수 없습니다. 그 밖의 서비스 이용에는 영향이 없습니다.</li>
            <li>
              처리 위탁: 메일 주소는 Supabase Inc.의 데이터베이스(서버 위치: {LETTER_DB_REGION})에 보관하고,
              메일은 Resend, Inc.(미국)를 통해 보냅니다. 메일을 보낼 때 메일 주소가 Resend의 서버로 전송됩니다.
            </li>
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">3. 수집을 원하지 않을 때</h2>
        <p>
          브라우저의 추적 방지 기능이나 광고·추적 차단 부가기능을 쓰면 Google 애널리틱스와 PostHog 모두 수집되지 않습니다.
          Google 애널리틱스만 끄려면{" "}
          <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            Google 애널리틱스 차단 브라우저 부가기능
          </a>
          을 쓸 수 있습니다. 어느 쪽도 서비스 이용에는 영향이 없습니다.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">4. 문의</h2>
        <p>
          개인정보 관련 문의는{" "}
          <a href="https://joon.is-a.dev/contact?app=nureongso" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            문의 페이지
          </a>
          로 보내 주세요.
        </p>
      </section>

      <p className="text-sm text-muted">시행일: 2026년 10월 27일</p>
    </article>
  );
}
