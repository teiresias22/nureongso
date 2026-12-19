/** 법안 쪽을 검색에 낼지. 사이트맵(sitemap.ts)과 법안 쪽 robots 가 같은 규칙을 쓴다 — 둘이 어긋나면
 *  사이트맵에 있는데 noindex 이거나, 사이트맵에서 뺐는데 색인되는 쪽이 생긴다.
 *
 *  법안 2.2만 쪽 대부분은 의안정보시스템 제안이유를 옮긴 것이라, 다 색인을 열어 두면 구글이 사이트 전체를
 *  '옮겨 온 얇은 쪽이 많은 곳' 으로 본다(2026-12 Search Console: 색인 737 · 미색인 1만). 이 사이트만의 정보가
 *  붙은 법안 — 본회의 표결, 공약 근거, 처리 결과 — 과 아직 검색 수요가 남은 최근 법안만 낸다.
 *  나머지도 의원 페이지에서 링크로 닿고 noindex, follow 라 그 링크는 계속 따라간다. */
export const RECENT_DAYS = 180;

const NO_RESULT = new Set(["대안반영폐기", "철회"]);

export function billListed(
  b: { proposed_at: string | null; proc_result: string | null },
  { voted, evidence }: { voted: boolean; evidence: boolean },
  now = new Date(),
) {
  if (voted || evidence) return true;
  const recent = new Date(now.getTime() - RECENT_DAYS * 86400e3).toISOString().slice(0, 10);
  if ((b.proposed_at ?? "") >= recent) return true;
  return !!b.proc_result && !NO_RESULT.has(b.proc_result);
}
