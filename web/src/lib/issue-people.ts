/** 주간 이슈 본문에 나온 현직 이름을 찾는다. 각 호 아래 '이 글에 나온 사람' 이 이걸로 의원 쪽에 링크한다 —
 *  이슈 글은 뉴스 검색으로 들어오는 쪽이고, 거기서 의원 쪽으로 이어지는 링크가 의원 쪽 검색 순위도 끌어올린다.
 *  원고에 링크를 손으로 달지 않아도 되게 자동으로 찾는다.
 *
 *  틀리게 링크하는 것이 빠뜨리는 것보다 나쁘다(다른 사람의 기록으로 보낸다). 그래서 보수적으로 고른다.
 *  - 세 글자 이상 이름만. 두 글자 이름은 보통 낱말과 겹친다.
 *  - 현직 안에서 이름이 겹치는 사람(동명이인)은 아무도 고르지 않는다.
 *  - 앞이 한글이면 안 된다(다른 낱말의 뒷부분). 뒤는 한글이 아니거나 조사·호칭으로 시작해야 한다.
 *  import 가 없어야 issue-people.check.mjs 가 node 로 바로 읽는다. */

const AFTER = [
  "원내대표", "최고위원", "위원장", "부의장", "구청장", "교육감", "의원", "대표", "의장", "장관", "시장", "지사",
  "군수", "총리", "후보", "측", "씨", "에게", "께서", "은", "는", "이", "가", "을", "를", "의", "와", "과", "도", "만", "로",
];
const HANGUL = /[가-힣]/;

export type Person = { code: string; name: string };

export function peopleIn<P extends Person>(text: string, people: P[]): P[] {
  const byName = new Map<string, P[]>();
  for (const p of people) {
    if (p.name.length < 3 || !/^[가-힣]+$/.test(p.name)) continue;
    byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  }
  const found: { at: number; p: P }[] = [];
  for (const [name, ps] of byName) {
    if (ps.length > 1) continue;
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
      if (at > 0 && HANGUL.test(text[at - 1])) continue;
      const rest = text.slice(at + name.length);
      if (rest && HANGUL.test(rest[0]) && !AFTER.some((a) => rest.startsWith(a))) continue;
      found.push({ at, p: ps[0] });
      break;
    }
  }
  // 글에 처음 나온 순서대로.
  return found.sort((a, b) => a.at - b.at).map((f) => f.p);
}
