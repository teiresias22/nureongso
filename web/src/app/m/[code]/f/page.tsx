import { MemberView, memberMetadata, type SP } from "../view";

/** 법안 필터·쪽, 발주 연도·쪽 검색어가 붙은 의원 화면. 요청마다 그린다.
 *  `/m/{code}?rep=…` 를 next.config.ts 의 rewrites 가 여기로 보낸다 — 주소창은 그대로다.
 *  크롤러는 robots.txt 가 `/m/*?*` 를 막아 거의 오지 않는다. canonical 은 `/m/{code}` 다. */
export const generateMetadata = memberMetadata;

export default async function MemberFiltered({
  params, searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<SP>;
}) {
  const { code } = await params;
  return MemberView({ code, sp: await searchParams });
}
