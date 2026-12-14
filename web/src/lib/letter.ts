/** 주간 이슈 뉴스레터 구독 폼 읽기. api/letter/route.ts 가 쓴다.
 *  지역별 '주간 기록 메일'(subscription.ts)과는 다른 명단이다 — 받는 사람이 고르는 것도, 보내는 내용도 다르다.
 *  import 가 없어야 letter.check.mjs 가 node 로 바로 읽는다. */
export type LetterParsed = { ok: true; email: string } | { ok: false; why: "bot" | "invalid" | "consent" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseLetter(f: FormData): LetterParsed {
  // 사람에게는 안 보이는 칸. 채워 왔으면 봇이다 — 받은 척만 한다.
  if (String(f.get("website") ?? "") !== "") return { ok: false, why: "bot" };
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, why: "invalid" };
  // 개인정보 수집·이용 동의. 체크하지 않으면 받지 않는다(브라우저의 required 를 건너뛴 요청도).
  if (String(f.get("agree") ?? "") !== "yes") return { ok: false, why: "consent" };
  return { ok: true, email };
}

/** 구독자 메일 주소를 두는 Supabase 서버의 위치. 개인정보처리방침의 국외 이전 고지에 그대로 실린다.
 *  Supabase 프로젝트 설정(General > Region)을 보고 채운다. 예: "대한민국(서울)", "일본(도쿄)", "미국(버지니아)".
 *  비어 있으면 실제 사이트에서 구독이 열리지 않는다 — 방침에 서버 위치 없이 메일 주소를 받지 않기 위해서다. */
export const LETTER_DB_REGION = "일본(도쿄)";

/** 메일을 실제로 보낼 수 있나. 서버 위치, service_role 키, Gmail 주소와 앱 비밀번호가 다 있어야 켜진다.
 *  주간 기록 메일(subscriptionOn, Resend)과는 따로 켜진다 — Resend 는 is-a.dev 같은 무료 공용 도메인을 받지 않는다.
 *  키는 있는지만 본다. 값은 api/letter/route.ts 밖에서 읽지 않는다. */
export const letterOn = () =>
  !!(
    LETTER_DB_REGION &&
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    process.env.GMAIL_USER &&
    process.env.GMAIL_APP_PASSWORD
  );

/** 폼을 보여 줄까. 실제 사이트에서는 켜졌을 때만. 미리보기·로컬에서는 화면을 확인할 수 있게 늘 보인다
 *  (키가 없으면 신청해도 '아직 준비 중' 으로 돌아온다). */
export const letterFormShown = () => letterOn() || process.env.VERCEL_ENV !== "production";
