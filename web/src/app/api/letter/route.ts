import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

import { letterOn, parseLetter } from "@/lib/letter";
import { SITE } from "@/lib/site";
import { isToken } from "@/lib/subscription";

/** 주간 이슈 뉴스레터 신청·확인·해지. 셋 다 POST 이고 결과는 /letter 화면으로 303.
 *
 *  api/subscription/route.ts 와 같은 방식이다. 구독 표(letter_subscriber)는 정책 없이 RLS 만 켰고 anon·authenticated
 *  권한도 거뒀으므로, service_role 키로 SQL 함수 셋만 부른다(supabase/schema.sql '주간 이슈 뉴스레터').
 *  이 키는 이 파일 밖에서 읽지 않는다. 확인·해지 링크의 토큰이 곧 열쇠다.
 *  메일 앱의 '구독 해지' 단추도 여기로 바로 POST 한다(RFC 8058, 본문은 읽지 않는다). */
const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

export async function POST(req: Request) {
  const url = new URL(req.url);
  const act = url.searchParams.get("do");
  const back = (done: string) => Response.redirect(new URL(`/letter?done=${done}`, req.url), 303);
  // 키가 다 들어오기 전(운영 DB 적용·Gmail 앱 비밀번호 전)에는 꺼져 있다. 실제 사이트에는 폼도 안 뜬다.
  if (!letterOn()) return back("off");

  if (act === "confirm" || act === "stop") {
    const t = url.searchParams.get("t") ?? "";
    if (!isToken(t)) return back("invalid");
    const fn = act === "confirm" ? "letter_confirm" : "letter_stop";
    const { data, error } = await admin().rpc(fn, { p_token: t });
    if (error) return back("busy");
    // 해지는 이미 지워진 것도 '해지됨' 이다. 메일 앱이 같은 요청을 두 번 보내기도 한다.
    if (act === "stop") return back("stopped");
    return back(data ? "confirmed" : "invalid");
  }
  if (act !== "subscribe") return back("invalid");

  const f = parseLetter(await req.formData());
  if (!f.ok) return back(f.why === "bot" ? "sent" : f.why);

  const { data: token, error } = await admin().rpc("letter_request", { p_email: f.email });
  // letter_busy: 한 시간에 확인 메일 30통을 넘겼다(남의 주소로 메일을 쏘지 못하게).
  if (error) return back("busy");
  // token 이 없으면 이미 확인된 주소이거나 10분 안에 보낸 주소다. 어느 쪽인지 알려 주지 않는다
  // (누가 구독 중인지 남이 알아내지 못하게). 보내기가 실패하면 10분 뒤에 다시 신청할 수 있다.
  if (token && !(await sendConfirm(f.email, token))) return back("busy");
  return back("sent");
}

/** 확인 메일은 Gmail(SMTP)로 보낸다. Resend 는 is-a.dev 같은 무료 공용 도메인을 받지 않아서다.
 *  GMAIL_USER 가 보내는 주소이고 GMAIL_APP_PASSWORD 는 그 계정의 앱 비밀번호(2단계 인증 필요)다.
 *  이 둘은 이 파일 밖에서 읽지 않는다. Gmail 은 하루에 약 500통까지 보낸다. */
const mailer = () =>
  nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  });

async function sendConfirm(email: string, token: string): Promise<boolean> {
  try {
    await mailer().sendMail({
      from: { name: "누렁소검은소", address: process.env.GMAIL_USER! },
      to: email,
      subject: "[누렁소검은소] 주간 이슈 뉴스레터 구독 확인",
      text: [
        `누렁소검은소 주간 이슈 뉴스레터 구독 신청을 받았습니다.`,
        `매주 한 번, 한 주의 정치 이슈 하나를 쟁점·확인된 사실·각 입장의 말·아직 모르는 것으로 나눠 보내 드립니다.`,
        ``,
        `아래 주소를 열고 '구독 확인'을 누르면 시작합니다(7일 안).`,
        `${SITE}/letter?do=confirm&t=${token}`,
        ``,
        `신청하지 않았다면 이 메일을 무시하세요. 확인하지 않은 신청은 7일 뒤 지웁니다.`,
        `저장하는 것: 메일 주소, 신청·동의·확인 시각.`,
        `구독을 그만두려면: ${SITE}/letter?do=stop&t=${token}`,
        `— 누렁소검은소 ${SITE}`,
      ].join("\n"),
    });
    return true;
  } catch {
    return false;
  }
}
