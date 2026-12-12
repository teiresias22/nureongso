import Link from "@/lib/link";
import { letterFormShown } from "@/lib/letter";

/** 주간 이슈 뉴스레터 구독 신청. 자바스크립트 없이 도는 보통 폼이다 — 결과는 /letter 가 보여 준다.
 *  실제 사이트에서는 메일 키가 다 들어오기 전에는 보이지 않는다(letterFormShown). */
export function LetterForm({ id = "letter" }: { id?: string }) {
  if (!letterFormShown()) return null;
  return (
    <form method="post" action="/api/letter?do=subscribe" className="space-y-2.5">
      <label htmlFor={`${id}-email`} className="block text-sm font-semibold">
        주간 이슈를 메일로 받기
      </label>
      <p className="text-xs leading-5 text-muted">
        매주 한 번, 한 주의 정치 이슈 하나를 쟁점·확인된 사실·각 입장의 말·아직 모르는 것으로 나눠 보냅니다.
        특정 정당이나 후보를 지지하거나 반대하지 않습니다.
      </p>
      {/* 사람에게는 보이지 않는 칸. 채워 오면 봇으로 보고 받은 척만 한다. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      <div className="flex flex-wrap gap-2">
        <input
          id={`${id}-email`}
          type="email"
          name="email"
          required
          maxLength={254}
          autoComplete="email"
          placeholder="메일 주소"
          className="min-w-52 flex-1 rounded-md border border-line bg-background px-3 py-2 text-base sm:text-sm"
        />
        <button className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">구독 신청</button>
      </div>
      <label className="flex items-start gap-2 text-xs leading-5">
        <input type="checkbox" name="agree" value="yes" required className="mt-1" />
        <span>(필수) 아래와 같이 개인정보를 수집·이용하는 데 동의합니다.</span>
      </label>
      <ul className="list-disc space-y-0.5 pl-5 text-xs leading-5 text-muted">
        <li>수집 항목: 메일 주소, 신청·동의·구독 확인 시각</li>
        <li>목적: 주간 이슈 뉴스레터 발송과 구독 확인·해지 처리</li>
        <li>보유 기간: 구독을 해지하면 바로 지웁니다. 확인 메일의 링크를 누르지 않은 신청은 7일 뒤 지웁니다.</li>
        <li>동의하지 않을 수 있으며, 이 경우 뉴스레터를 받을 수 없습니다.</li>
      </ul>
      <p className="text-xs leading-5 text-muted">
        확인 메일의 링크를 눌러야 구독이 시작되고, 메일마다 해지 링크가 있습니다.{" "}
        <Link href="/privacy#letter" className="underline underline-offset-2">개인정보처리방침</Link>
      </p>
    </form>
  );
}
