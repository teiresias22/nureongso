import { MemberView, memberMetadata } from "./view";

/** 검색어 없는 의원 화면. 한 번 그려 Vercel ISR 에 두고 모든 지역·크롤러가 같이 쓴다.
 *
 *  전에는 법안 필터·쪽 검색어를 읽느라 요청마다 그렸고, 그 위의 CDN 캐시(3일)는 지역마다·주소마다
 *  따로라 역대 4천여 명을 크롤러가 여러 지역에서 돌면 거의 안 맞았다. 2026-10 Active CPU 1위였고
 *  11-08 Fluid Active CPU 초과로 12-08 까지 사이트가 402 로 멈췄다.
 *  필터·쪽 검색어가 붙은 주소는 next.config.ts 의 rewrites 가 f/page.tsx 로 보낸다.
 *
 *  하루로 둔다 — DB 조회 캐시(lib/db.ts)가 하루라 ISR 은 둘 중 짧은 쪽을 따른다. 수집이 하루 한 번이다. */
export const revalidate = 86400;

/** 빌드 때는 아무도 미리 그리지 않고(빌드가 4천 명 DB 조회로 길어진다), 처음 열릴 때 그려 둔다.
 *  빈 배열이 없으면 Next 는 이 동적 세그먼트를 요청마다 그린다(빌드 표의 ƒ). */
export function generateStaticParams() {
  return [];
}

export const generateMetadata = memberMetadata;

export default async function MemberPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return MemberView({ code, sp: {} });
}
