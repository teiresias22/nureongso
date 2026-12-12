// 실행: node web/src/lib/issue-md.check.mjs  (Node 24 가 .ts 를 그대로 읽는다. 22 는 --experimental-strip-types)
import assert from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { inline, isSlug, parseBody, splitFront } from "./issue-md.ts";

assert.ok(isSlug("2026-12-12"));
assert.ok(!isSlug("../etc"));
assert.ok(!isSlug("README"));

assert.equal(splitFront("제목 없음"), null);
assert.equal(splitFront("---\ntitle: a\ndate: 12월\n---\n"), null);
const f = splitFront("---\ntitle: 제목: 부제\ndate: 2026-12-12\ndraft: true\n---\n본문");
assert.deepStrictEqual(f.meta, { title: "제목: 부제", date: "2026-12-12", period: "", summary: "", draft: true });
assert.equal(f.body, "본문");

// 굵게·링크. http(s) 가 아닌 링크와 HTML 은 글자로 남는다.
assert.deepStrictEqual(inline("**가** 나 [다](https://e.com/x)"), [
  { t: "b", text: "가" }, { t: "text", text: " 나 " }, { t: "a", text: "다", href: "https://e.com/x" },
]);
assert.deepStrictEqual(inline("[x](javascript:alert(1)) <b>"), [{ t: "text", text: "[x](javascript:alert(1)) <b>" }]);

const b = parseBody(`> 인용
> 이어짐

**굵은 문단**

- 하나
- 둘
  - 둘의 안
- 셋

1. 첫째
2. 둘째

## 제목
### 작은 제목
문단 한 줄
다음 줄`);
assert.deepStrictEqual(b.map((x) => x.t), ["quote", "p", "list", "list", "h", "h", "p"]);
assert.equal(b[0].text[0].text, "인용 이어짐");
assert.equal(b[2].items.length, 3);
assert.equal(b[2].items[1].children[0].items[0].text[0].text, "둘의 안");
assert.equal(b[3].ordered, true);
assert.equal(b[4].level, 2);
assert.equal(b[5].level, 3);
assert.equal(b[6].text[0].text, "문단 한 줄 다음 줄");

// 실제 호가 모두 읽히는가
const dir = new URL("../../content/issues/", import.meta.url);
for (const name of readdirSync(dir).filter((n) => n.endsWith(".md") && n !== "README.md")) {
  assert.ok(isSlug(name.slice(0, -3)), `${name}: 파일 이름은 영문 소문자·숫자·- 만`);
  const p = splitFront(readFileSync(new URL(name, dir), "utf8"));
  assert.ok(p, `${name}: 머리말(title, date)이 없다`);
  assert.ok(parseBody(p.body).length > 0, `${name}: 본문이 비었다`);
}
console.log("issue-md.check ok");
