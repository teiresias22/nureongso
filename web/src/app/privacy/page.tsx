import { LETTER_DB_REGION, letterFormShown } from "@/lib/letter";
import { pageOg } from "@/lib/site";

const TITLE = "개인정보처리방침";
const DESC = "누렁소검은소가 처리하는 개인정보와 그 처리 방식, 이용자의 권리를 안내합니다.";

export const metadata = {
  title: TITLE,
  alternates: { canonical: "/privacy" },
  description: DESC,
  ...pageOg(`누렁소검은소 — ${TITLE}`, DESC, "/privacy"),
};

const LINK = "underline underline-offset-2";

export default function PrivacyPage() {
  // 뉴스레터 구독이 열리기 전(실제 사이트에 메일 키·서버 위치가 없을 때)에는 그 항목을 싣지 않는다.
  const letter = letterFormShown();
  const region = LETTER_DB_REGION || "확인 중";
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-10 leading-7">
      <h1 className="text-2xl font-bold">{TITLE}</h1>
      <p>
        누렁소검은소(이하 &lsquo;서비스&rsquo;)는 회원가입이 없고 이름·연락처 같은 개인정보를 받지 않습니다.
        다만 사이트가 얼마나 쓰이는지 알기 위해 아래와 같이 방문 통계를 수집합니다.
        {letter && " 주간 이슈 뉴스레터를 신청한 분에 한해서는 메일 주소를 받습니다(아래 2항)."}
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">1. 방문 통계</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>항목: 방문한 페이지 주소, 방문 일시, 기기·브라우저 종류, 대략적인 지역(국가·도시 수준), 유입 경로, 브라우저 쿠키에 저장되는 임의 식별자</li>
          <li>목적: 방문자 수와 많이 보는 페이지를 집계해 서비스를 개선하기 위함</li>
          <li>광고에 쓰지 않으며, 광고 개인화와 Google 신호 데이터 수집은 꺼 두었습니다.</li>
          <li>
            처리 위탁 및 국외 이전: Google LLC의 Google 애널리틱스(GA4)와 PostHog Inc.의 PostHog로 처리합니다.
            위 정보는 방문할 때마다 인터넷으로 각 회사의 서버(Google은 미국 등, PostHog는 미국)로 전송·보관됩니다.
          </li>
          <li>보유 기간: Google 애널리틱스는 14개월이 지나면 지워집니다. PostHog는 PostHog의 보관 정책을 따릅니다.</li>
          <li>
            각 회사의 처리 방식은{" "}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className={LINK}>
              Google 개인정보처리방침
            </a>
            과{" "}
            <a href="https://posthog.com/privacy" target="_blank" rel="noopener noreferrer" className={LINK}>
              PostHog 개인정보처리방침
            </a>
            을 따릅니다.
          </li>
          <li>
            수집을 원하지 않으면 브라우저의 추적 방지 기능이나 광고·추적 차단 부가기능을 쓰면 됩니다. Google 애널리틱스만 끄려면{" "}
            <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer" className={LINK}>
              Google 애널리틱스 차단 브라우저 부가기능
            </a>
            을 쓸 수 있습니다. 어느 쪽도 서비스 이용에는 영향이 없습니다.
          </li>
        </ul>
      </section>

      {letter && (
        <section id="letter" className="space-y-2">
          <h2 className="text-lg font-semibold">2. 주간 이슈 뉴스레터</h2>
          <ul className="list-disc space-y-1 pl-6">
            <li>항목: 메일 주소, 신청·동의·구독 확인 시각</li>
            <li>목적: 주간 이슈 뉴스레터 발송과 구독 확인·해지 처리. 다른 용도로 쓰거나 남에게 넘기지 않습니다.</li>
            <li>
              보유 기간: 구독을 해지하면 바로 지웁니다. 확인 메일의 링크를 누르지 않은 신청은 7일 뒤 지웁니다.
              해지는 모든 메일 아래의 해지 링크로 언제든 할 수 있습니다.
            </li>
            <li>동의하지 않을 수 있으며, 이 경우 뉴스레터를 받을 수 없습니다. 그 밖의 서비스 이용에는 영향이 없습니다.</li>
            <li>
              처리 위탁 및 국외 이전: 메일 주소는 Supabase Inc.의 데이터베이스(서버 위치: {region})에 신청할 때 전송·보관하고,
              메일은 Google LLC(미국)의 Gmail을 통해 보냅니다. 메일을 보낼 때마다 메일 주소가 Google의 서버(미국 등)로 전송되며,
              보낸 메일은 Gmail의 보낸편지함에 남고 Google의 보관 정책에 따라 보관됩니다.
            </li>
            <li>
              국외 이전을 원하지 않으면 신청하지 않거나 구독을 해지하면 됩니다. 이 경우 뉴스레터를 받을 수 없습니다.
            </li>
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{letter ? "3" : "2"}. 파기</h2>
        <p>
          보유 기간이 지나거나 목적을 다한 정보는 지체 없이 지웁니다. 전자 파일은 되살릴 수 없는 방법으로 삭제합니다.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{letter ? "4" : "3"}. 이용자의 권리</h2>
        <p>
          이용자는 언제든 자신의 개인정보에 대해 열람, 정정, 삭제, 처리 정지를 요구하고 동의를 철회할 수 있습니다.
          아래 문의 페이지로 요청하면 지체 없이 처리하고 결과를 알려 드립니다. 만 14세 미만 아동의 개인정보는 받지 않습니다.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{letter ? "5" : "4"}. 개인정보 보호책임자와 문의</h2>
        <p>
          개인정보 보호책임자는 서비스 운영자입니다. 개인정보 관련 문의, 요구, 불만은{" "}
          <a href="https://joon.is-a.dev/contact?app=nureongso" target="_blank" rel="noopener noreferrer" className={LINK}>
            문의 페이지
          </a>
          로 보내 주세요. 개인정보 침해에 관한 상담은 개인정보침해신고센터(국번 없이 118)와
          개인정보분쟁조정위원회(1833-6972)에도 할 수 있습니다.
        </p>
      </section>

      <p className="text-sm text-muted">시행일: 2026년 12월 12일 (이전 방침: 2026년 10월 27일)</p>
    </article>
  );
}
