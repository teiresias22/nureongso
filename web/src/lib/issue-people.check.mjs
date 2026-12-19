// 실행: node web/src/lib/issue-people.check.mjs  (Node 24 가 .ts 를 그대로 읽는다. 22 는 --experimental-strip-types)
import assert from "node:assert";
import { peopleIn } from "./issue-people.ts";

const P = [
  { code: "a", name: "한병도" }, { code: "b", name: "정점식" }, { code: "c", name: "김민석" },
  { code: "d", name: "이수진" }, { code: "e", name: "이수진" }, // 동명이인
  { code: "f", name: "김현" }, // 두 글자
  { code: "g", name: "박정" }, { code: "h", name: "조정식" },
];
const names = (t) => peopleIn(t, P).map((p) => p.code);

// 호칭·조사 앞, 문장부호 앞, 글 끝에서 찾고 처음 나온 순서로.
assert.deepStrictEqual(names("정점식 원내대표는 반대했고 한병도 원내대표가 답했다."), ["b", "a"]);
assert.deepStrictEqual(names("(김민석) 대표의 말: 김민석."), ["c"]);
assert.deepStrictEqual(names("마지막은 한병도"), ["a"]);
// 한 사람은 한 번만.
assert.deepStrictEqual(names("한병도 의원, 한병도 의원"), ["a"]);
// 동명이인·두 글자 이름은 고르지 않는다.
assert.deepStrictEqual(names("이수진 의원과 김현 의원"), []);
// 다른 낱말 안에 든 이름은 고르지 않는다.
assert.deepStrictEqual(names("대조정식 대한조정식회"), []);
assert.deepStrictEqual(names("김민석탄 정점식품"), []);

console.log("issue-people ok");
